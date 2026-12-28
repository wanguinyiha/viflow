import { NextRequest } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { requireUser } from "@/lib/api-auth";
import { json, pgErrorCode, pgMessage } from "@/lib/api-response";
import { db } from "@/lib/db";
import {
  favouriteVisitors,
  invitations,
  residentProfiles,
  rooms,
  visitLogs,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import { generateVisitCode, toTSTZ } from "@/lib/visit-code";
import { residentVisitorScope } from "@/lib/tenant-scopes";
import { checkInvitationTransition, checkVisitTransition } from "@/lib/state-machine";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

/** Max concurrent authorized/checked-in visits per resident (matches the UI guard). */
const MAX_ACTIVE_VISITS = 4;

export async function POST(request: NextRequest) {
  const auth = await requireUser(["resident"]);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const { action, ...data } = body as Row & { action: string };
    const residentId = auth.userId;

    switch (action) {
      case "create_invitation": {
        const {
          visitorEmail,
          visitorName,
          visitorId,
          roomId,
          visitStart,
          visitEnd,
          reason,
          vehicleRegistration,
        } = data as {
          visitorEmail?: string;
          visitorName?: string;
          visitorId?: string;
          roomId?: string;
          visitStart?: string;
          visitEnd?: string;
          reason?: string;
          vehicleRegistration?: string;
        };

        if (!visitorEmail || !roomId || !visitStart) {
          return json(
            { error: "visitorEmail, roomId, and visitStart required" },
            { status: 400 }
          );
        }

        const [active] = await db
          .select({ value: sql<number>`count(*)::int` })
          .from(visits)
          .where(
            and(
              eq(visits.residentId, residentId),
              sql`${visits.status} in ('authorized', 'checked_in')`
            )
          );
        if ((active?.value ?? 0) >= MAX_ACTIVE_VISITS) {
          return json({ error: "Active visit limit reached (4)." }, { status: 400 });
        }

        const [room] = await db
          .select({ id: rooms.id, hostelId: rooms.hostelId })
          .from(rooms)
          .innerJoin(residentProfiles, eq(residentProfiles.roomId, rooms.id))
          .where(eq(residentProfiles.userId, residentId))
          .limit(1);
        if (!room || room.id !== roomId) {
          return json({ error: "Invalid room" }, { status: 400 });
        }

        try {
          const [invitation] = await db
            .insert(invitations)
            .values({
              visitCode: generateVisitCode(),
              residentId,
              visitorId: visitorId || null,
              visitorEmail,
              visitorName: visitorName || null,
              roomId,
              hostelId: room.hostelId,
              visitStart: new Date(toTSTZ(visitStart) ?? visitStart),
              visitEnd: visitEnd ? new Date(toTSTZ(visitEnd) ?? visitEnd) : null,
              reason: reason || null,
              vehicleRegistration: vehicleRegistration || null,
              status: "pending",
            })
            .returning();

          return json({ invitation }, { status: 201 });
        } catch (error) {
          if (pgErrorCode(error) === "23503") {
            return json({ error: "Visitor not found" }, { status: 400 });
          }
          throw error;
        }
      }

      case "cancel_invitation": {
        const { invitationId } = data as { invitationId?: string };
        if (!invitationId) {
          return json({ error: "invitationId required" }, { status: 400 });
        }

        const [inv] = await db
          .select({ id: invitations.id, status: invitations.status })
          .from(invitations)
          .where(
            and(
              eq(invitations.id, invitationId),
              eq(invitations.residentId, residentId)
            )
          )
          .limit(1);
        if (!inv) return json({ error: "Invitation not found" }, { status: 404 });
        const cancelViolation = checkInvitationTransition(inv.status, "cancelled");
        if (cancelViolation) {
          return json({ error: cancelViolation }, { status: 409 });
        }

        await db
          .update(invitations)
          .set({ status: "cancelled", updatedAt: new Date() })
          .where(eq(invitations.id, invitationId));

        return json({ success: true });
      }

      case "cancel_visit": {
        const { visitId } = data as { visitId?: string };
        if (!visitId) return json({ error: "visitId required" }, { status: 400 });

        const [visit] = await db
          .select({ id: visits.id, status: visits.status })
          .from(visits)
          .where(and(eq(visits.id, visitId), eq(visits.residentId, residentId)))
          .limit(1);
        if (!visit) return json({ error: "Visit not found" }, { status: 404 });
        const cancelViolation = checkVisitTransition(visit.status, "denied");
        if (cancelViolation) {
          return json({ error: cancelViolation }, { status: 409 });
        }

        await db.transaction(async (tx) => {
          await tx
            .update(visits)
            .set({ status: "denied", updatedAt: new Date() })
            .where(eq(visits.id, visitId));
          await tx.insert(visitLogs).values({
            visitId,
            action: "cancelled_by_resident",
            performedBy: residentId,
            notes: "Cancelled by resident",
          });
        });

        return json({ success: true });
      }

      case "add_favourite": {
        const { visitorId, label, visitorName, visitorEmail, visitorPhone } =
          data as {
            visitorId?: string;
            label?: string;
            visitorName?: string;
            visitorEmail?: string;
            visitorPhone?: string;
          };
        if (!visitorId) {
          return json({ error: "visitorId required" }, { status: 400 });
        }

        const [known] = await db
          .select({ id: visitorProfiles.id })
          .from(visitorProfiles)
          .where(and(eq(visitorProfiles.id, visitorId), residentVisitorScope(residentId)))
          .limit(1);
        if (!known) return json({ error: "Visitor not found" }, { status: 404 });

        try {
          const [fav] = await db
            .insert(favouriteVisitors)
            .values({
              residentId,
              visitorId,
              label: label || null,
              visitorName: visitorName || null,
              visitorEmail: visitorEmail || null,
              visitorPhone: visitorPhone || null,
            })
            .returning({ id: favouriteVisitors.id });

          const [row] = await db
            .select()
            .from(favouriteVisitors)
            .leftJoin(
              visitorProfiles,
              eq(favouriteVisitors.visitorId, visitorProfiles.id)
            )
            .where(eq(favouriteVisitors.id, fav.id))
            .limit(1);

          return json(
            {
              favourite: {
                ...row.favourite_visitors,
                visitor: row.visitor_profiles
                  ? {
                      id: row.visitor_profiles.id,
                      full_name: row.visitor_profiles.fullName,
                      email: row.visitor_profiles.email,
                      phone: row.visitor_profiles.phone,
                      photo_url: row.visitor_profiles.photoUrl,
                    }
                  : null,
              },
            },
            { status: 201 }
          );
        } catch (error) {
          if (pgErrorCode(error) === "23505") {
            return json(
              { error: "Already in your favourites." },
              { status: 400 }
            );
          }
          throw error;
        }
      }

      case "update_favourite": {
        const { favouriteId, label, visitorName, visitorEmail, visitorPhone } =
          data as {
            favouriteId?: string;
            label?: string;
            visitorName?: string;
            visitorEmail?: string;
            visitorPhone?: string;
          };
        if (!favouriteId) {
          return json({ error: "favouriteId required" }, { status: 400 });
        }

        const [fav] = await db
          .select({ id: favouriteVisitors.id })
          .from(favouriteVisitors)
          .where(
            and(
              eq(favouriteVisitors.id, favouriteId),
              eq(favouriteVisitors.residentId, residentId)
            )
          )
          .limit(1);
        if (!fav) return json({ error: "Favourite not found" }, { status: 404 });

        await db
          .update(favouriteVisitors)
          .set({
            label: label ?? null,
            visitorName: visitorName ?? null,
            visitorEmail: visitorEmail ?? null,
            visitorPhone: visitorPhone ?? null,
          })
          .where(eq(favouriteVisitors.id, favouriteId));

        const [row] = await db
          .select()
          .from(favouriteVisitors)
          .leftJoin(
            visitorProfiles,
            eq(favouriteVisitors.visitorId, visitorProfiles.id)
          )
          .where(eq(favouriteVisitors.id, favouriteId))
          .limit(1);

        return json({
          favourite: {
            ...row.favourite_visitors,
            visitor: row.visitor_profiles
              ? {
                  id: row.visitor_profiles.id,
                  full_name: row.visitor_profiles.fullName,
                  email: row.visitor_profiles.email,
                  phone: row.visitor_profiles.phone,
                  photo_url: row.visitor_profiles.photoUrl,
                }
              : null,
          },
        });
      }

      case "remove_favourite": {
        const { favouriteId } = data as { favouriteId?: string };
        if (!favouriteId) {
          return json({ error: "favouriteId required" }, { status: 400 });
        }

        const [fav] = await db
          .select({ id: favouriteVisitors.id })
          .from(favouriteVisitors)
          .where(
            and(
              eq(favouriteVisitors.id, favouriteId),
              eq(favouriteVisitors.residentId, residentId)
            )
          )
          .limit(1);
        if (!fav) return json({ error: "Favourite not found" }, { status: 404 });

        await db
          .delete(favouriteVisitors)
          .where(eq(favouriteVisitors.id, favouriteId));
        return json({ success: true });
      }

      default:
        return json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (error) {
    console.error("Resident CRUD error:", error);
    return json({ error: pgMessage(error) }, { status: 500 });
  }
}
