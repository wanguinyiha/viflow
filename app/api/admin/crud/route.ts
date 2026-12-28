import bcrypt from "bcryptjs";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  assignableRole,
  deactivateUserSchema,
  findManageableUser,
  updateUserSchema,
} from "@/lib/admin-users";
import { requireUser } from "@/lib/api-auth";
import { json, pgErrorCode, pgMessage } from "@/lib/api-response";
import { db } from "@/lib/db";
import {
  activityReviews,
  auditLogs,
  invitations,
  profiles,
  residentProfiles,
  rooms,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import {
  invitationCancelled,
  visitorDenied,
  adminVisitDenied,
  activityFlagged,
  roomChanged,
} from "@/lib/notifications";
import { sendPasswordReset } from "@/lib/password-reset";
import {
  changeRoom,
  countResidents,
  lockRoom,
  placeInRoom,
  removeFromRoom,
  ResidencyError,
} from "@/lib/residency";
import { hostelScope } from "@/lib/tenancy";
import { residentScope, visitorScope, visitScope } from "@/lib/tenant-scopes";
import {
  cancelPlannedVisits,
  closeInvitation,
  lockResidentSlots,
  lockVisit,
  moveVisit,
  VisitRuleError,
} from "@/lib/visit-rules";

export const dynamic = "force-dynamic";

const GUARD_ACTIONS = new Set([
  "verify_visitor_id",
  "verify_visitor_photo",
  "deny_visit",
]);

type Row = Record<string, unknown>;

const roomCapacitySchema = z.object({
  roomId: z.uuid(),
  capacity: z.number().int().min(1).max(50),
});

async function logAudit(
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, unknown>,
  userId?: string,
  hostelId?: string | null
) {
  await db.insert(auditLogs).values({
    action,
    entityType,
    entityId,
    details,
    userId: userId ?? null,
    hostelId: hostelId ?? null,
  });
}

async function listAdminIds(hostelId: string | null): Promise<string[]> {
  const rows = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.role, "admin"),
        isNull(profiles.deactivatedAt),
        hostelScope(hostelId, profiles.hostelId)
      )
    );
  return rows.map((r) => r.id);
}

/** Tells visitors with an account that their planned visits were cancelled. */
async function notifyCancelled(cancelled: { id: string; visitorId: string | null }[]) {
  const visitorIds = cancelled.flatMap((c) => (c.visitorId ? [c.visitorId] : []));
  if (visitorIds.length === 0) return;
  const visitors = await db
    .select({ id: visitorProfiles.id, userId: visitorProfiles.userId })
    .from(visitorProfiles)
    .where(inArray(visitorProfiles.id, visitorIds));
  const userIds = new Map(visitors.map((v) => [v.id, v.userId]));
  await Promise.all(
    cancelled.map((c) =>
      invitationCancelled({
        visitorUserId: (c.visitorId && userIds.get(c.visitorId)) || null,
        residentName: "Your host",
        invitationId: c.id,
      })
    )
  );
}

export async function POST(request: Request) {
  const auth = await requireUser(["admin", "guard"]);
  if (!auth.ok) return auth.response;
  if (!auth.hostelId) {
    return json({ error: "Your account is not linked to a hostel" }, { status: 403 });
  }
  const hostelId = auth.hostelId;

  try {
    const body = await request.json();
    const { action, ...data } = body as Row & { action: string };

    if (auth.role !== "admin" && !GUARD_ACTIONS.has(action)) {
      return json({ error: "Insufficient permissions" }, { status: 403 });
    }

    switch (action) {
      case "create_user": {
        const { email, password, fullName, phone, role, roomId, studentNumber } = data as {
          email?: string;
          password?: string;
          fullName?: string;
          phone?: string;
          role?: "admin" | "resident" | "guard" | "visitor";
          roomId?: string;
          studentNumber?: string;
        };
        if (!email || !password || !fullName || !role) {
          return json({ error: "Missing required fields" }, { status: 400 });
        }

        if (!assignableRole.safeParse(role).success) {
          return json({ error: "Invalid role" }, { status: 400 });
        }

        if (role === "resident" && !roomId) {
          return json({ error: "Room is required for residents" }, { status: 400 });
        }

        // Case-insensitive: the plain unique index on email wouldn't catch
        // NEWRESIDENT@ vs newresident@, and login lowercases anyway.
        const [dup] = await db
          .select({ id: profiles.id })
          .from(profiles)
          .where(sql`lower(${profiles.email}) = lower(${email})`)
          .limit(1);
        if (dup) {
          return json({ error: "An account with this email already exists." }, {
            status: 400,
          });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        try {
          const user = await db.transaction(async (tx) => {
            const [profile] = await tx
              .insert(profiles)
              .values({
                fullName,
                email,
                passwordHash,
                phone: phone || null,
                role,
                hostelId: auth.hostelId,
                // The admin vouches for the address.
                emailVerifiedAt: new Date(),
              })
              .returning({ id: profiles.id, email: profiles.email });

            if (role === "resident") {
              await placeInRoom(tx, { userId: profile.id, hostelId, roomId: roomId!, studentNumber });
            }

            if (role === "visitor") {
              await tx.insert(visitorProfiles).values({
                userId: profile.id,
                fullName,
                email,
                phone: phone || null,
              });
            }

            return profile;
          });

          await logAudit(
            "user_created",
            "profile",
            user.id,
            { email, full_name: fullName, role },
            auth.userId,
            auth.hostelId
          );

          return json({ user }, { status: 201 });
        } catch (error) {
          if (pgErrorCode(error) === "23505") {
            return json({ error: "An account with this email already exists." }, {
              status: 400,
            });
          }
          throw error;
        }
      }

      case "update_user": {
        const parsed = updateUserSchema.safeParse(data);
        if (!parsed.success) {
          return json({ error: "Invalid user details" }, { status: 400 });
        }
        const { userId, fullName, phone, role } = parsed.data;
        if (role && userId === auth.userId) {
          return json({ error: "You cannot change your own role" }, { status: 400 });
        }

        const updates: Partial<typeof profiles.$inferInsert> = {};
        if (fullName) updates.fullName = fullName;
        if (phone !== undefined) updates.phone = phone || null;
        if (role) updates.role = role;
        const changedFields = Object.keys(updates);
        if (changedFields.length === 0) {
          return json({ error: "Nothing to update" }, { status: 400 });
        }

        const updated = await db.transaction(async (tx) => {
          const user = await findManageableUser(tx, auth.hostelId, eq(profiles.id, userId));
          if (!user) return false;

          await tx.update(profiles).set(updates).where(eq(profiles.id, user.id));
          await tx.insert(auditLogs).values({
            action: "user_updated",
            entityType: "profile",
            entityId: user.id,
            details: {
              changed_fields: changedFields,
              previous_role: user.role,
              new_role: role ?? user.role,
            },
            userId: auth.userId,
            hostelId: auth.hostelId,
          });
          return true;
        });

        if (!updated) return json({ error: "User not found" }, { status: 404 });
        return json({ success: true });
      }

      case "deactivate_user": {
        const parsed = deactivateUserSchema.safeParse(data);
        if (!parsed.success) {
          return json({ error: "Valid userId required" }, { status: 400 });
        }
        const { userId } = parsed.data;
        if (userId === auth.userId) {
          return json({ error: "You cannot deactivate yourself" }, { status: 400 });
        }

        const result = await db.transaction(async (tx) => {
          // First, as everywhere: visits are locked before anything else.
          await lockResidentSlots(tx, userId);
          const user = await findManageableUser(tx, auth.hostelId, eq(profiles.id, userId));
          if (!user) return null;

          const roomFreed = await removeFromRoom(tx, userId);

          // The role stays, so the account can be switched back on as it was.
          await tx
            .update(profiles)
            .set({ deactivatedAt: new Date() })
            .where(eq(profiles.id, userId));

          const cancelled = await cancelPlannedVisits(tx, userId, auth.userId);
          const inside = await tx
            .select({ id: visits.id })
            .from(visits)
            .where(and(eq(visits.residentId, userId), eq(visits.status, "checked_in")));

          await tx.insert(auditLogs).values({
            action: "user_deactivated",
            entityType: "profile",
            entityId: userId,
            details: {
              previous_role: user.role,
              room_freed: roomFreed,
              cancelled_invitations: cancelled.length,
            },
            userId: auth.userId,
            hostelId: auth.hostelId,
          });
          return { cancelled, visitorsInside: inside.length };
        });

        if (!result) return json({ error: "User not found" }, { status: 404 });
        await notifyCancelled(result.cancelled);
        return json({
          success: true,
          cancelledInvitations: result.cancelled.length,
          visitorsInside: result.visitorsInside,
        });
      }

      case "reactivate_user": {
        const parsed = deactivateUserSchema.safeParse(data);
        if (!parsed.success) {
          return json({ error: "Valid userId required" }, { status: 400 });
        }
        const { userId } = parsed.data;

        const reactivated = await db.transaction(async (tx) => {
          const user = await findManageableUser(tx, auth.hostelId, eq(profiles.id, userId));
          if (!user) return false;
          await tx.update(profiles).set({ deactivatedAt: null }).where(eq(profiles.id, userId));
          await tx.insert(auditLogs).values({
            action: "user_reactivated",
            entityType: "profile",
            entityId: userId,
            details: { role: user.role },
            userId: auth.userId,
            hostelId: auth.hostelId,
          });
          return true;
        });

        if (!reactivated) return json({ error: "User not found" }, { status: 404 });
        return json({ success: true });
      }

      case "reset_password": {
        const { email } = data as { email?: string };
        if (!email) return json({ error: "email required" }, { status: 400 });

        const profile = await db.transaction((tx) =>
          findManageableUser(
            tx,
            auth.hostelId,
            sql`lower(${profiles.email}) = lower(${email})`
          )
        );
        if (!profile) return json({ error: "User not found" }, { status: 404 });

        if (!(await sendPasswordReset(profile))) {
          return json({ error: "The reset email could not be sent." }, { status: 502 });
        }

        return json({ success: true });
      }

      case "assign_room": {
        const { roomId, userId } = data as { roomId?: string; userId?: string };
        if (!roomId || !userId) {
          return json({ error: "roomId and userId required" }, { status: 400 });
        }

        const found = await db.transaction(async (tx) => {
          await lockResidentSlots(tx, userId);
          const user = await findManageableUser(tx, hostelId, eq(profiles.id, userId));
          if (!user) return false;
          await placeInRoom(tx, { userId, hostelId, roomId });
          return true;
        });
        if (!found) return json({ error: "User not found" }, { status: 404 });

        return json({ success: true }, { status: 201 });
      }

      case "unassign_room": {
        const { residentProfileId } = data as { residentProfileId?: string };
        if (!residentProfileId) {
          return json({ error: "residentProfileId required" }, { status: 400 });
        }

        const cancelled = await db.transaction(async (tx) => {
          const [resident] = await tx
            .select({ userId: residentProfiles.userId })
            .from(residentProfiles)
            .where(
              and(eq(residentProfiles.id, residentProfileId), residentScope(auth.hostelId))
            )
            .limit(1);
          if (!resident) return null;
          await lockResidentSlots(tx, resident.userId);

          if (!(await removeFromRoom(tx, resident.userId))) return null;
          return cancelPlannedVisits(tx, resident.userId, auth.userId);
        });

        if (!cancelled) return json({ error: "Resident not found" }, { status: 404 });
        await notifyCancelled(cancelled);
        return json({ success: true });
      }

      case "change_room": {
        const { residentProfileId, newRoomId } = data as {
          residentProfileId?: string;
          newRoomId?: string;
        };
        if (!residentProfileId || !newRoomId) {
          return json({ error: "residentProfileId and newRoomId required" }, { status: 400 });
        }

        const { fullName, oldRoom, newRoom } = await db.transaction(async (tx) => {
          const moved = await changeRoom(tx, { residentProfileId, hostelId, roomId: newRoomId });
          await tx.insert(auditLogs).values({
            action: "room_changed",
            entityType: "resident_profile",
            entityId: residentProfileId,
            details: { old_room_id: moved.oldRoom.id, new_room_id: newRoomId },
            userId: auth.userId,
            hostelId,
          });
          return moved;
        });

        const adminIds = await listAdminIds(hostelId);
        await Promise.all(
          adminIds.map((adminId) =>
            roomChanged({
              adminUserId: adminId,
              residentName: fullName,
              oldRoom: `${oldRoom.block} — ${oldRoom.roomNumber}`,
              newRoom: `${newRoom.block} — ${newRoom.roomNumber}`,
              residentId: residentProfileId,
            })
          )
        );
        return json({ success: true });
      }

      case "update_resident_status": {
        const { residentProfileId, status } = data as {
          residentProfileId?: string;
          status?: "pending_verification" | "active" | "inactive";
        };
        if (!residentProfileId || !status) {
          return json({ error: "residentProfileId and status required" }, { status: 400 });
        }

        const cancelled = await db.transaction(async (tx) => {
          const [resident] = await tx
            .select({ userId: residentProfiles.userId })
            .from(residentProfiles)
            .where(
              and(eq(residentProfiles.id, residentProfileId), residentScope(auth.hostelId))
            )
            .limit(1);
          if (!resident) return null;
          await lockResidentSlots(tx, resident.userId);
          await tx
            .update(residentProfiles)
            .set({ status })
            .where(eq(residentProfiles.id, residentProfileId));
          return status === "active"
            ? []
            : cancelPlannedVisits(tx, resident.userId, auth.userId);
        });

        if (!cancelled) return json({ error: "Resident not found" }, { status: 404 });
        await notifyCancelled(cancelled);
        return json({ success: true });
      }

      case "verify_visitor_id": {
        const { visitorProfileId, verified } = data as {
          visitorProfileId?: string;
          verified?: boolean;
        };
        if (!visitorProfileId) {
          return json({ error: "visitorProfileId required" }, { status: 400 });
        }

        const [visitor] = await db
          .update(visitorProfiles)
          .set({ idVerified: verified ?? true })
          .where(and(eq(visitorProfiles.id, visitorProfileId), visitorScope(auth.hostelId)))
          .returning({ id: visitorProfiles.id });
        if (!visitor) return json({ error: "Visitor not found" }, { status: 404 });
        return json({ success: true });
      }

      case "verify_visitor_photo": {
        const { visitorProfileId, verified } = data as {
          visitorProfileId?: string;
          verified?: boolean;
        };
        if (!visitorProfileId) {
          return json({ error: "visitorProfileId required" }, { status: 400 });
        }

        const [visitor] = await db
          .update(visitorProfiles)
          .set({ photoVerified: verified ?? true })
          .where(and(eq(visitorProfiles.id, visitorProfileId), visitorScope(auth.hostelId)))
          .returning({ id: visitorProfiles.id });
        if (!visitor) return json({ error: "Visitor not found" }, { status: 404 });
        return json({ success: true });
      }

      case "create_room": {
        const { roomNumber, block, floor } = data as {
          roomNumber?: string;
          block?: string;
          floor?: number;
        };
        if (!roomNumber || !block) {
          return json({ error: "Room number and block required" }, { status: 400 });
        }

        try {
          const [room] = await db
            .insert(rooms)
            .values({
              roomNumber,
              block,
              floor: floor || (block === "A" ? 1 : 2),
              isOccupied: false,
              hostelId: auth.hostelId,
            })
            .returning();
          return json({ room }, { status: 201 });
        } catch (error) {
          return json({ error: pgMessage(error) }, { status: 400 });
        }
      }

      case "set_room_capacity": {
        const parsed = roomCapacitySchema.safeParse(data);
        if (!parsed.success) {
          return json({ error: "Enter a number of places from 1 to 50" }, { status: 400 });
        }
        const { roomId, capacity } = parsed.data;

        await db.transaction(async (tx) => {
          const room = await lockRoom(tx, hostelId, roomId);
          if (!room) throw new ResidencyError("Room not found", 404);
          const living = await countResidents(tx, roomId);
          if (capacity < living) {
            throw new ResidencyError(`${living} residents live here. Move someone out first.`);
          }
          await tx.update(rooms).set({ capacity }).where(eq(rooms.id, roomId));
          await tx.insert(auditLogs).values({
            action: "room_capacity_changed",
            entityType: "room",
            entityId: roomId,
            details: { old_capacity: room.capacity, new_capacity: capacity },
            userId: auth.userId,
            hostelId,
          });
        });
        return json({ success: true });
      }

      case "delete_room": {
        const { roomId } = data as { roomId?: string };
        if (!roomId) return json({ error: "roomId required" }, { status: 400 });

        const [room] = await db
          .select({ id: rooms.id })
          .from(rooms)
          .where(and(eq(rooms.id, roomId), hostelScope(auth.hostelId, rooms.hostelId)))
          .limit(1);
        if (!room) return json({ error: "Room not found" }, { status: 404 });

        const [occupant] = await db
          .select({ id: residentProfiles.id })
          .from(residentProfiles)
          .where(eq(residentProfiles.roomId, roomId))
          .limit(1);
        if (occupant) return json({ error: "Cannot delete occupied room" }, { status: 400 });

        try {
          await db.delete(rooms).where(eq(rooms.id, roomId));
        } catch (error) {
          return json({ error: pgMessage(error) }, { status: 400 });
        }
        return json({ success: true });
      }

      case "cancel_invitation": {
        const { invitationId } = data as { invitationId?: string };
        if (!invitationId) {
          return json({ error: "invitationId required" }, { status: 400 });
        }

        const inv = await db.transaction((tx) =>
          closeInvitation(
            tx,
            and(
              eq(invitations.id, invitationId),
              hostelScope(auth.hostelId, invitations.hostelId)
            ),
            "cancelled",
            { action: "cancelled_by_admin", performedBy: auth.userId }
          )
        );
        await logAudit(
          "invitation_cancelled",
          "invitation",
          invitationId,
          { visit_code: inv.visitCode },
          auth.userId,
          auth.hostelId
        );

        const [visitor] = inv.visitorId
          ? await db
              .select({ userId: visitorProfiles.userId })
              .from(visitorProfiles)
              .where(eq(visitorProfiles.id, inv.visitorId))
          : [];
        await invitationCancelled({
          visitorUserId: visitor?.userId ?? null,
          residentName: "Your host",
          invitationId,
        });

        return json({ success: true });
      }

      case "deny_visit": {
        const { visitId, reason } = data as { visitId?: string; reason?: string };
        if (!visitId) return json({ error: "visitId required" }, { status: 400 });

        const visit = await db.transaction(async (tx) => {
          const locked = await lockVisit(
            tx,
            and(eq(visits.id, visitId), hostelScope(auth.hostelId, visits.hostelId))
          );
          await moveVisit(tx, locked, "denied", {
            action: "denied",
            performedBy: auth.userId,
            notes: reason,
          });
          return locked;
        });

        await logAudit(
          "visit_denied",
          "visit",
          visitId,
          { reason: reason || "No reason provided" },
          auth.userId,
          auth.hostelId
        );

        await visitorDenied({
          residentId: visit.residentId,
          visitorName: visit.visitorName,
          visitId,
        });

        const adminIds = await listAdminIds(auth.hostelId);
        await Promise.all(
          adminIds.map((adminId) =>
            adminVisitDenied({
              adminUserId: adminId,
              visitorName: visit.visitorName,
              visitId,
            })
          )
        );

        return json({ success: true });
      }

      case "flag_activity": {
        const { visitId, reason } = data as { visitId?: string; reason?: string };
        if (!visitId || !reason) {
          return json({ error: "visitId and reason required" }, { status: 400 });
        }

        const [visit] = await db
          .select({ id: visits.id })
          .from(visits)
          .where(and(eq(visits.id, visitId), hostelScope(auth.hostelId, visits.hostelId)))
          .limit(1);
        if (!visit) return json({ error: "Visit not found" }, { status: 404 });

        const [review] = await db
          .insert(activityReviews)
          .values({
            visitId,
            reviewedBy: auth.userId,
            action: "flagged",
            reason,
          })
          .returning({ id: activityReviews.id });

        const adminIds = await listAdminIds(auth.hostelId);
        await Promise.all(
          adminIds.map((adminId) =>
            activityFlagged({
              adminUserId: adminId,
              title: "Activity Flagged for Review",
              message: `Activity flagged: ${reason}`,
              activityReviewId: review.id,
            })
          )
        );

        return json({ success: true }, { status: 201 });
      }

      case "resolve_activity": {
        const { reviewId, notes } = data as { reviewId?: string; notes?: string };
        if (!reviewId) return json({ error: "reviewId required" }, { status: 400 });

        const [review] = await db
          .update(activityReviews)
          .set({ action: "resolved", notes })
          .where(
            and(
              eq(activityReviews.id, reviewId),
              visitScope(auth.hostelId, activityReviews.visitId)
            )
          )
          .returning({ id: activityReviews.id });
        if (!review) return json({ error: "Review not found" }, { status: 404 });
        return json({ success: true });
      }

      case "escalate_activity": {
        const { reviewId, notes } = data as { reviewId?: string; notes?: string };
        if (!reviewId) return json({ error: "reviewId required" }, { status: 400 });

        const [review] = await db
          .update(activityReviews)
          .set({ action: "escalated", notes })
          .where(
            and(
              eq(activityReviews.id, reviewId),
              visitScope(auth.hostelId, activityReviews.visitId)
            )
          )
          .returning({ id: activityReviews.id });
        if (!review) return json({ error: "Review not found" }, { status: 404 });
        return json({ success: true });
      }

      default:
        return json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof VisitRuleError || error instanceof ResidencyError) {
      return json({ error: error.message }, { status: error.status });
    }
    console.error("Admin CRUD error:", error);
    return json({ error: pgMessage(error) }, { status: 500 });
  }
}
