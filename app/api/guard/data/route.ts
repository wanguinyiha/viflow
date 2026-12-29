import { NextRequest } from "next/server";
import { and, desc, eq, gte, inArray, notExists, or, sql, type SQL } from "drizzle-orm";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { leaveBy } from "@/lib/curfew";
import { signSnapshot, type SnapshotEntry } from "@/lib/access-code";
import { db } from "@/lib/db";
import { startOfHostelDay } from "@/lib/hostel-time";
import { hostelScope } from "@/lib/tenancy";
import { visitScope } from "@/lib/tenant-scopes";
import { INVITATION_ENTRY_STATES } from "@/lib/state-machine";
import { entryError, invitationClosesAt } from "@/lib/visit-rules";
import { visitWindow } from "@/lib/visit-window";
import { idCheck } from "@/lib/visitor-photos";
import { matchInvitation, matchInvitations } from "@/lib/watchlist";
import {
  activityReviews,
  hostels,
  invitations,
  profiles,
  rooms,
  vehicles,
  visitLogs,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import { reportError } from "@/lib/report-error";

export const dynamic = "force-dynamic";

async function countRows(
  table: typeof visits | typeof activityReviews,
  where?: SQL
): Promise<number> {
  const [row] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(table)
    .where(where);
  return row?.value ?? 0;
}

/**
 * Read dispatcher for guard pages: dashboard stats, active visits, the
 * activity log, flagged reviews, and the verify-code lookup chain.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(["guard", "admin"]);
  if (!auth.ok) return auth.response;

  const type = request.nextUrl.searchParams.get("type");
  const scope = hostelScope(auth.hostelId, visits.hostelId);

  try {
    switch (type) {
      case "stats": {
        const today = startOfHostelDay();
        const [visitorsToday, currentlyInside, pendingVerification, flaggedActivity, logRows] =
          await Promise.all([
            countRows(visits, and(gte(visits.createdAt, today), scope)),
            countRows(visits, and(eq(visits.status, "checked_in"), scope)),
            countRows(visits, and(eq(visits.status, "authorized"), scope)),
            countRows(
              activityReviews,
              and(
                eq(activityReviews.action, "flagged"),
                visitScope(auth.hostelId, activityReviews.visitId)
              )
            ),
            db
              .select({
                id: visitLogs.id,
                action: visitLogs.action,
                created_at: visitLogs.createdAt,
                has_visit: sql<boolean>`(${visits.id} is not null)`,
                visitor_name: visitorProfiles.fullName,
                room_number: rooms.roomNumber,
                block: rooms.block,
              })
              .from(visitLogs)
              .leftJoin(visits, eq(visitLogs.visitId, visits.id))
              .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
              .leftJoin(rooms, eq(visits.roomId, rooms.id))
              .where(and(gte(visitLogs.createdAt, today), scope))
              .orderBy(desc(visitLogs.createdAt))
              .limit(10),
          ]);

        // PostgREST shape: visit is null when the visit row is missing, and
        // its visitor/room embeds are null when their FKs are null.
        const logs = logRows.map((row) => ({
          id: row.id,
          action: row.action,
          created_at: row.created_at,
          visit: row.has_visit
            ? {
                visitor: row.visitor_name
                  ? { full_name: row.visitor_name }
                  : null,
                room:
                  row.room_number !== null && row.block !== null
                    ? { room_number: row.room_number, block: row.block }
                    : null,
              }
            : null,
        }));

        return json({
          visitors_today: visitorsToday,
          currently_inside: currentlyInside,
          pending_verification: pendingVerification,
          flagged_activity: flaggedActivity,
          logs,
        });
      }

      case "active": {
        const data = await db
          .select()
          .from(visits)
          .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
          .leftJoin(profiles, eq(visits.residentId, profiles.id))
          .leftJoin(rooms, eq(visits.roomId, rooms.id))
          .innerJoin(invitations, eq(visits.invitationId, invitations.id))
          .innerJoin(hostels, eq(visits.hostelId, hostels.id))
          .where(and(eq(visits.status, "checked_in"), scope))
          .orderBy(desc(visits.checkedInAt));

        const rows = data.map((r) => ({
          ...r.visits,
          leave_by: leaveBy({
            checkedInAt: r.visits.checkedInAt ?? r.visits.updatedAt,
            visitStart: r.invitations.visitStart,
            visitEnd: r.invitations.visitEnd,
            curfew: r.hostels.curfewEnd,
          }),
          visitor: r.visitor_profiles
            ? {
                full_name: r.visitor_profiles.fullName,
                email: r.visitor_profiles.email,
              }
            : null,
          resident: r.profiles ? { full_name: r.profiles.fullName } : null,
          room: r.rooms
            ? { room_number: r.rooms.roomNumber, block: r.rooms.block }
            : null,
        }));
        return json({ data: rows });
      }

      case "log": {
        const data = await db
          .select()
          .from(visitLogs)
          .leftJoin(visits, eq(visitLogs.visitId, visits.id))
          .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
          .leftJoin(profiles, eq(visits.residentId, profiles.id))
          .leftJoin(rooms, eq(visits.roomId, rooms.id))
          .where(scope)
          .orderBy(desc(visitLogs.createdAt))
          .limit(100);

        const rows = data.map((r) => ({
          ...r.visit_logs,
          visit: r.visits
            ? {
                visit_code: r.visits.visitCode,
                visitor: r.visitor_profiles
                  ? { full_name: r.visitor_profiles.fullName }
                  : null,
                resident: r.profiles ? { full_name: r.profiles.fullName } : null,
                room: r.rooms
                  ? { room_number: r.rooms.roomNumber, block: r.rooms.block }
                  : null,
              }
            : null,
        }));
        return json({ data: rows });
      }

      case "activity": {
        const data = await db
          .select()
          .from(activityReviews)
          .leftJoin(visits, eq(activityReviews.visitId, visits.id))
          .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
          .where(scope)
          .orderBy(desc(activityReviews.createdAt))
          .limit(50);

        const rows = data.map((r) => ({
          ...r.activity_reviews,
          visitor: r.visitor_profiles
            ? {
                full_name: r.visitor_profiles.fullName,
                email: r.visitor_profiles.email,
              }
            : null,
        }));
        return json({ data: rows });
      }

      case "search": {
        const code = (request.nextUrl.searchParams.get("code") ?? "")
          .trim()
          .toUpperCase();
        if (!code) return json({ data: null });

        const data = await lookupByCode(code, auth.hostelId);
        return json({ data });
      }

      case "access_snapshot": {
        const privateKey = process.env.ACCESS_CODE_PRIVATE_KEY;
        if (!privateKey) {
          return json({ error: "Access codes not configured" }, { status: 503 });
        }

        const codes = await buildSnapshotCodes(auth.hostelId);
        const signed = await signSnapshot(privateKey, { codes });
        return json({ snapshot: signed });
      }

      default:
        return json({ error: "Unknown type" }, { status: 400 });
    }
  } catch (error) {
    reportError("Guard data error", error);
    return json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * The verify-page lookup: visit by code first, then invitation fallback
 * (with visitor-by-email resolution and status mapping), then vehicle
 * enrichment. Returns null when nothing matches.
 */
async function lookupByCode(code: string, actorHostelId: string | null) {
  const visitRows = await db
    .select()
    .from(visits)
    .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
    .leftJoin(profiles, eq(visits.residentId, profiles.id))
    .leftJoin(rooms, eq(visits.roomId, rooms.id))
    .leftJoin(invitations, eq(visits.invitationId, invitations.id))
    .where(and(eq(visits.visitCode, code), hostelScope(actorHostelId, visits.hostelId)))
    .limit(1);

  const v = visitRows[0];
  if (v) {
    const refused =
      v.invitations && ["pending", "authorized"].includes(v.visits.status)
        ? entryError(v.invitations)
        : null;
    const atGate =
      v.visits.status === "checked_in" || (v.visits.status === "authorized" && !refused);
    const result = {
      ...v.visits,
      is_invitation_fallback: false,
      watchlist: await matchInvitation(db, actorHostelId, v.visits.invitationId),
      entry_error: refused,
      id_check: atGate && v.visitor_profiles ? idCheck(v.visitor_profiles) : null,
      visitor: v.visitor_profiles
        ? {
            id: v.visitor_profiles.id,
            full_name: v.visitor_profiles.fullName,
            id_verified: v.visitor_profiles.idVerified,
            email: v.visitor_profiles.email,
          }
        : null,
      resident: v.profiles ? { full_name: v.profiles.fullName } : null,
      room: v.rooms
        ? { room_number: v.rooms.roomNumber, block: v.rooms.block }
        : null,
      invitation: v.invitations
        ? {
            visit_start: v.invitations.visitStart,
            status: v.invitations.status,
            visitor_email: v.invitations.visitorEmail,
            reason: v.invitations.reason,
            vehicle_registration: v.invitations.vehicleRegistration,
          }
        : null,
      vehicle: null as Record<string, unknown> | null,
    };
    return enrichVehicle(result);
  }

  const invRows = await db
    .select()
    .from(invitations)
    .leftJoin(rooms, eq(invitations.roomId, rooms.id))
    .leftJoin(visitorProfiles, eq(invitations.visitorId, visitorProfiles.id))
    .leftJoin(profiles, eq(invitations.residentId, profiles.id))
    .where(
      and(
        eq(invitations.visitCode, code),
        hostelScope(actorHostelId, invitations.hostelId)
      )
    )
    .limit(1);

  const inv = invRows[0];
  if (!inv) return null;

  let visitor = inv.visitor_profiles;
  if (!visitor && inv.invitations.visitorEmail) {
    const [byEmail] = await db
      .select()
      .from(visitorProfiles)
      .where(
        sql`lower(${visitorProfiles.email}) = lower(${inv.invitations.visitorEmail})`
      )
      .limit(1);
    visitor = byEmail;
  }

  const rawStatus = inv.invitations.status;
  const mappedStatus =
    rawStatus === "accepted" || rawStatus === "pending"
      ? "authorized"
      : rawStatus;

  const result = {
    id: inv.invitations.id,
    visit_code: inv.invitations.visitCode,
    status: mappedStatus,
    checked_in_at: null as Date | null,
    resident_id: inv.invitations.residentId,
    is_invitation_fallback: true,
    watchlist: await matchInvitation(db, actorHostelId, inv.invitations.id),
    entry_error: entryError(inv.invitations),
    // They have not accepted this hostel's invitation, so their photos stay private.
    id_check: null,
    invitation_id: inv.invitations.id,
    room_id: inv.invitations.roomId,
    visitor: visitor
      ? {
          id: visitor.id,
          full_name: visitor.fullName,
          id_verified: visitor.idVerified,
          email: visitor.email,
        }
      : null,
    resident: inv.profiles ? { full_name: inv.profiles.fullName } : null,
    room: inv.rooms
      ? { room_number: inv.rooms.roomNumber, block: inv.rooms.block }
      : null,
    invitation: {
      visit_start: inv.invitations.visitStart,
      status: inv.invitations.status,
      visitor_email: inv.invitations.visitorEmail,
      reason: inv.invitations.reason,
      vehicle_registration: inv.invitations.vehicleRegistration,
    },
    vehicle: null as Record<string, unknown> | null,
  };
  return enrichVehicle(result);
}

async function enrichVehicle<
  T extends {
    visitor: { id: string } | null;
    invitation: { vehicle_registration: string | null } | null;
    vehicle: Record<string, unknown> | null;
  },
>(result: T) {
  const visitorId = result.visitor?.id;
  const plate = result.invitation?.vehicle_registration;
  if (!visitorId || !plate) return result;

  const [vehicle] = await db
    .select({
      registration_number: vehicles.registrationNumber,
      make: vehicles.make,
      model: vehicles.model,
      color: vehicles.color,
    })
    .from(vehicles)
    .where(
      and(eq(vehicles.visitorId, visitorId), eq(vehicles.registrationNumber, plate))
    )
    .limit(1);

  if (vehicle) result.vehicle = vehicle;
  return result;
}

/**
 * Payload for the offline access snapshot: everyone inside, plus every visit
 * and unused invitation that can be entered now or within two days. Capped so
 * guards can verify codes without a server round-trip.
 */
async function buildSnapshotCodes(actorHostelId: string | null): Promise<SnapshotEntry[]> {
  const validity = (start: Date, end: Date | null) => {
    const { opensAt, closesAt } = visitWindow(start, end);
    return {
      nbf: Math.floor(opensAt.getTime() / 1000),
      exp: Math.floor(closesAt.getTime() / 1000),
    };
  };
  const canEnterSoon = and(
    inArray(invitations.status, [...INVITATION_ENTRY_STATES]),
    sql`${invitationClosesAt} > now()`,
    sql`${invitations.visitStart} < now() + interval '48 hours'`
  );

  const visitRows = await db
    .select({
      id: visits.id,
      invitationId: visits.invitationId,
      code: visits.visitCode,
      status: visits.status,
      visitorName: visitorProfiles.fullName,
      inviteeName: invitations.visitorName,
      residentName: profiles.fullName,
      roomNumber: rooms.roomNumber,
      block: rooms.block,
      visitStart: invitations.visitStart,
      visitEnd: invitations.visitEnd,
    })
    .from(visits)
    .innerJoin(invitations, eq(visits.invitationId, invitations.id))
    .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
    .leftJoin(profiles, eq(visits.residentId, profiles.id))
    .leftJoin(rooms, eq(visits.roomId, rooms.id))
    .where(
      and(
        or(
          eq(visits.status, "checked_in"),
          and(inArray(visits.status, ["pending", "authorized"]), canEnterSoon)
        ),
        hostelScope(actorHostelId, visits.hostelId)
      )
    )
    .orderBy(desc(visits.createdAt))
    .limit(500);

  const invitationRows = await db
    .select({
      id: invitations.id,
      code: invitations.visitCode,
      visitorName: visitorProfiles.fullName,
      inviteeName: invitations.visitorName,
      residentName: profiles.fullName,
      roomNumber: rooms.roomNumber,
      block: rooms.block,
      visitStart: invitations.visitStart,
      visitEnd: invitations.visitEnd,
    })
    .from(invitations)
    .leftJoin(visitorProfiles, eq(invitations.visitorId, visitorProfiles.id))
    .leftJoin(profiles, eq(invitations.residentId, profiles.id))
    .leftJoin(rooms, eq(invitations.roomId, rooms.id))
    .where(
      and(
        canEnterSoon,
        notExists(
          db
            .select({ one: sql`1` })
            .from(visits)
            .where(eq(visits.invitationId, invitations.id))
        ),
        hostelScope(actorHostelId, invitations.hostelId)
      )
    )
    .orderBy(desc(invitations.createdAt))
    .limit(500);

  const watchlist = await matchInvitations(db, actorHostelId, [
    ...visitRows.map((r) => r.invitationId),
    ...invitationRows.map((r) => r.id),
  ]);

  const visitCodes: SnapshotEntry[] = visitRows.map((r) => ({
    kind: "visit" as const,
    id: r.id,
    code: r.code,
    status: r.status,
    name: r.visitorName ?? r.inviteeName ?? "Visitor",
    resident: r.residentName,
    room: r.roomNumber,
    block: r.block,
    ...validity(r.visitStart, r.visitEnd),
    watchlist: watchlist.get(r.invitationId),
  }));

  const invitationCodes: SnapshotEntry[] = invitationRows.map((r) => ({
    kind: "invitation" as const,
    id: r.id,
    code: r.code,
    status: "authorized",
    name: r.visitorName ?? r.inviteeName ?? "Visitor",
    resident: r.residentName,
    room: r.roomNumber,
    block: r.block,
    ...validity(r.visitStart, r.visitEnd),
    watchlist: watchlist.get(r.id),
  }));

  return [...visitCodes, ...invitationCodes];
}
