import { NextRequest } from "next/server";
import { and, desc, eq, gte, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import { startOfHostelDay } from "@/lib/hostel-time";
import { INVITATION_ENTRY_STATES } from "@/lib/state-machine";
import { residentVisitorScope } from "@/lib/tenant-scopes";
import { invitationClosesAt } from "@/lib/visit-rules";
import {
  favouriteVisitors,
  invitations,
  residentProfiles,
  rooms,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import { reportError } from "@/lib/report-error";

export const dynamic = "force-dynamic";

/**
 * Read dispatcher for resident pages. Every row is scoped to the caller's
 * own resident profile — no userId is accepted from the client.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(["resident"]);
  if (!auth.ok) return auth.response;

  const type = request.nextUrl.searchParams.get("type");
  const residentId = auth.userId;

  try {
    switch (type) {
      case "stats": {
        const [room, active, pending, total, recentVisits] = await Promise.all([
          db
            .select({
              room_number: rooms.roomNumber,
              block: rooms.block,
              floor: rooms.floor,
            })
            .from(residentProfiles)
            .innerJoin(rooms, eq(residentProfiles.roomId, rooms.id))
            .where(eq(residentProfiles.userId, residentId))
            .limit(1),
          db
            .select({ value: sql<number>`count(*)::int` })
            .from(visits)
            .where(
              and(
                eq(visits.residentId, residentId),
                inArray(visits.status, ["checked_in"])
              )
            ),
          db
            .select({ value: sql<number>`count(*)::int` })
            .from(invitations)
            .where(
              and(
                eq(invitations.residentId, residentId),
                eq(invitations.status, "pending")
              )
            ),
          db
            .select({ value: sql<number>`count(*)::int` })
            .from(visits)
            .where(eq(visits.residentId, residentId)),
          db
            .select({
              id: visits.id,
              created_at: visits.createdAt,
              status: visits.status,
              checked_in_at: visits.checkedInAt,
              checked_out_at: visits.checkedOutAt,
              visitor: { full_name: visitorProfiles.fullName },
              room: { room_number: rooms.roomNumber, block: rooms.block },
            })
            .from(visits)
            .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
            .leftJoin(rooms, eq(visits.roomId, rooms.id))
            .where(eq(visits.residentId, residentId))
            .orderBy(desc(visits.createdAt))
            .limit(5),
        ]);

        return json({
          room: room[0] ?? null,
          stats: {
            active: active[0]?.value ?? 0,
            pending: pending[0]?.value ?? 0,
            total: total[0]?.value ?? 0,
          },
          recent_visits: recentVisits,
        });
      }

      case "room": {
        const [row] = await db
          .select({ room_id: residentProfiles.roomId })
          .from(residentProfiles)
          .where(eq(residentProfiles.userId, residentId))
          .limit(1);
        return json({ room_id: row?.room_id ?? null });
      }

      case "active": {
        const data = await db
          .select()
          .from(visits)
          .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
          .leftJoin(rooms, eq(visits.roomId, rooms.id))
          .leftJoin(invitations, eq(visits.invitationId, invitations.id))
          .where(
            and(
              eq(visits.residentId, residentId),
              inArray(visits.status, ["authorized", "checked_in"])
            )
          )
          .orderBy(desc(visits.createdAt));

        const rows = data.map((r) => ({
          ...r.visits,
          visitor: r.visitor_profiles
            ? {
                full_name: r.visitor_profiles.fullName,
              }
            : null,
          room: r.rooms
            ? { room_number: r.rooms.roomNumber, block: r.rooms.block }
            : null,
          invitation: r.invitations
            ? {
                reason: r.invitations.reason,
                visit_start: r.invitations.visitStart,
              }
            : null,
        }));
        return json({ data: rows });
      }

      // Everyone on the way, inside, or gone since this morning.
      case "live": {
        const status = sql<string>`coalesce(${visits.status}::text, 'invited')`;
        const data = await db
          .select({
            invitation_id: invitations.id,
            name: sql<string>`coalesce(${visitorProfiles.fullName}, ${invitations.visitorName}, ${invitations.visitorEmail})`,
            status,
            visit_start: invitations.visitStart,
            checked_in_at: visits.checkedInAt,
            checked_out_at: visits.checkedOutAt,
          })
          .from(invitations)
          .leftJoin(visits, eq(visits.invitationId, invitations.id))
          .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
          .where(
            and(
              eq(invitations.residentId, residentId),
              or(
                eq(visits.status, "checked_in"),
                and(eq(visits.status, "checked_out"), gte(visits.checkedOutAt, startOfHostelDay())),
                and(
                  or(isNull(visits.id), eq(visits.status, "authorized")),
                  inArray(invitations.status, [...INVITATION_ENTRY_STATES]),
                  sql`${invitationClosesAt} > now()`
                )
              )
            )
          )
          .orderBy(
            sql`case ${status} when 'checked_in' then 0 when 'checked_out' then 2 else 1 end`,
            invitations.visitStart
          )
          .limit(50);
        return json({ data });
      }

      case "history": {
        const data = await db
          .select()
          .from(visits)
          .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
          .leftJoin(rooms, eq(visits.roomId, rooms.id))
          .where(eq(visits.residentId, residentId))
          .orderBy(desc(visits.createdAt));

        const rows = data.map((r) => ({
          ...r.visits,
          visitor: r.visitor_profiles
            ? { full_name: r.visitor_profiles.fullName }
            : null,
          room: r.rooms
            ? { room_number: r.rooms.roomNumber, block: r.rooms.block }
            : null,
        }));
        return json({ data: rows });
      }

      case "visitors": {
        const data = await db
          .select({
            visitor_id: visits.visitorId,
            created_at: visits.createdAt,
            visitor: {
              id: visitorProfiles.id,
              full_name: visitorProfiles.fullName,
              email: visitorProfiles.email,
              phone: visitorProfiles.phone,
              id_verified: visitorProfiles.idVerified,
            },
          })
          .from(visits)
          .innerJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
          .where(eq(visits.residentId, residentId))
          .orderBy(desc(visits.createdAt));
        return json({ data });
      }

      case "invitations": {
        const data = await db
          .select()
          .from(invitations)
          .leftJoin(visitorProfiles, eq(invitations.visitorId, visitorProfiles.id))
          .leftJoin(rooms, eq(invitations.roomId, rooms.id))
          .where(eq(invitations.residentId, residentId))
          .orderBy(desc(invitations.createdAt));

        const rows = data.map((r) => ({
          ...r.invitations,
          visitor: r.visitor_profiles
            ? { full_name: r.visitor_profiles.fullName }
            : null,
          room: r.rooms
            ? { room_number: r.rooms.roomNumber, block: r.rooms.block }
            : null,
        }));
        return json({ data: rows });
      }

      case "invitation": {
        const id = request.nextUrl.searchParams.get("id");
        if (!id) return json({ error: "id required" }, { status: 400 });

        const data = await db
          .select()
          .from(invitations)
          .leftJoin(visitorProfiles, eq(invitations.visitorId, visitorProfiles.id))
          .leftJoin(rooms, eq(invitations.roomId, rooms.id))
          .where(
            and(eq(invitations.id, id), eq(invitations.residentId, residentId))
          )
          .limit(1);

        if (!data[0]) return json({ error: "Invitation not found" }, { status: 404 });

        const r = data[0];
        return json({
          data: {
            ...r.invitations,
            visitor: r.visitor_profiles
              ? {
                  full_name: r.visitor_profiles.fullName,
                  email: r.visitor_profiles.email,
                  phone: r.visitor_profiles.phone,
                }
              : null,
            room: r.rooms
              ? { room_number: r.rooms.roomNumber, block: r.rooms.block }
              : null,
          },
        });
      }

      case "favourites": {
        const data = await db
          .select()
          .from(favouriteVisitors)
          .leftJoin(
            visitorProfiles,
            eq(favouriteVisitors.visitorId, visitorProfiles.id)
          )
          .where(eq(favouriteVisitors.residentId, residentId))
          .orderBy(desc(favouriteVisitors.createdAt));

        const rows = data.map((r) => ({
          ...r.favourite_visitors,
          visitor: r.visitor_profiles
            ? {
                id: r.visitor_profiles.id,
                full_name: r.visitor_profiles.fullName,
                email: r.visitor_profiles.email,
                phone: r.visitor_profiles.phone,
              }
            : null,
        }));
        return json({ data: rows });
      }

      case "search_visitors": {
        const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
        if (!q) return json({ data: [] });

        const pattern = `%${q}%`;
        const data = await db
          .select({
            id: visitorProfiles.id,
            full_name: visitorProfiles.fullName,
            email: visitorProfiles.email,
            phone: visitorProfiles.phone,
            id_verified: visitorProfiles.idVerified,
          })
          .from(visitorProfiles)
          .where(
            and(
              // Only people this resident already knows, never the whole table.
              residentVisitorScope(residentId),
              or(
                ilike(visitorProfiles.fullName, pattern),
                ilike(visitorProfiles.email, pattern)
              )
            )
          )
          .limit(10);
        return json({ data });
      }

      default:
        return json({ error: "Unknown type" }, { status: 400 });
    }
  } catch (error) {
    reportError("Resident data error", error);
    return json({ error: "Internal server error" }, { status: 500 });
  }
}
