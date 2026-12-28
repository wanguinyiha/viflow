import bcrypt from "bcryptjs";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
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
import { lockRoom } from "@/lib/residency";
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
              })
              .returning({ id: profiles.id, email: profiles.email });

            if (role === "resident") {
              if (!(await lockRoom(tx, auth.hostelId, roomId!))) {
                throw new Error("Room not found");
              }
              const [occupant] = await tx
                .select({ id: residentProfiles.id })
                .from(residentProfiles)
                .where(eq(residentProfiles.roomId, roomId!))
                .limit(1);
              if (occupant) {
                throw Object.assign(new Error("Room is already occupied"), {
                  code: "ROOM_OCCUPIED",
                });
              }

              await tx.insert(residentProfiles).values({
                userId: profile.id,
                roomId: roomId!,
                studentNumber: studentNumber || null,
                status: "active",
              });
              await tx
                .update(rooms)
                .set({ isOccupied: true })
                .where(eq(rooms.id, roomId!));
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
          if (error instanceof Error && error.message === "Room not found") {
            return json({ error: error.message }, { status: 404 });
          }
          if (error instanceof Error && error.message === "Room is already occupied") {
            return json({ error: error.message }, { status: 400 });
          }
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

          const [residence] = await tx
            .delete(residentProfiles)
            .where(eq(residentProfiles.userId, userId))
            .returning({ roomId: residentProfiles.roomId });
          if (residence) {
            await tx.update(rooms).set({ isOccupied: false }).where(eq(rooms.id, residence.roomId));
          }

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
              room_freed: !!residence,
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

        try {
          const found = await db.transaction(async (tx) => {
            const user = await findManageableUser(tx, auth.hostelId, eq(profiles.id, userId));
            const room = await lockRoom(tx, auth.hostelId, roomId);
            if (!user || !room) return false;

            const [existing] = await tx
              .select({ id: residentProfiles.id })
              .from(residentProfiles)
              .where(eq(residentProfiles.roomId, roomId))
              .limit(1);
            if (existing) {
              throw Object.assign(new Error("Room is already occupied"), {
                code: "ROOM_OCCUPIED",
              });
            }

            const [existingUser] = await tx
              .select({ id: residentProfiles.id })
              .from(residentProfiles)
              .where(eq(residentProfiles.userId, userId))
              .limit(1);
            if (existingUser) {
              throw Object.assign(new Error("User already has a room assigned"), {
                code: "USER_HAS_ROOM",
              });
            }

            await tx.insert(residentProfiles).values({
              userId,
              roomId,
              status: "active",
            });
            await tx
              .update(rooms)
              .set({ isOccupied: true })
              .where(eq(rooms.id, roomId));
            return true;
          });
          if (!found) return json({ error: "User or room not found" }, { status: 404 });
        } catch (error) {
          if (
            error instanceof Error &&
            (error.message === "Room is already occupied" ||
              error.message === "User already has a room assigned")
          ) {
            return json({ error: error.message }, { status: 400 });
          }
          throw error;
        }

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

          const [profile] = await tx
            .delete(residentProfiles)
            .where(eq(residentProfiles.id, residentProfileId))
            .returning({ roomId: residentProfiles.roomId });
          if (!profile) return null;

          await tx
            .update(rooms)
            .set({ isOccupied: false })
            .where(eq(rooms.id, profile.roomId));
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

        const [currentProfile] = await db
          .select({ roomId: residentProfiles.roomId, userId: residentProfiles.userId })
          .from(residentProfiles)
          .where(
            and(eq(residentProfiles.id, residentProfileId), residentScope(auth.hostelId))
          )
          .limit(1);
        if (!currentProfile) return json({ error: "Resident not found" }, { status: 404 });

        const [newRoom] = await db
          .select({ roomNumber: rooms.roomNumber, block: rooms.block })
          .from(rooms)
          .where(and(eq(rooms.id, newRoomId), hostelScope(auth.hostelId, rooms.hostelId)))
          .limit(1);
        if (!newRoom) return json({ error: "Room not found" }, { status: 404 });

        const [newRoomOccupant] = await db
          .select({ id: residentProfiles.id })
          .from(residentProfiles)
          .where(eq(residentProfiles.roomId, newRoomId))
          .limit(1);
        if (newRoomOccupant) {
          return json({ error: "New room is already occupied" }, { status: 400 });
        }

        const [oldRoom, residentUser] = await Promise.all([
          currentProfile.roomId
            ? db
                .select({ roomNumber: rooms.roomNumber, block: rooms.block })
                .from(rooms)
                .where(eq(rooms.id, currentProfile.roomId))
                .limit(1)
                .then((r) => r[0])
            : Promise.resolve(undefined),
          db
            .select({ fullName: profiles.fullName })
            .from(profiles)
            .where(eq(profiles.id, currentProfile.userId))
            .limit(1)
            .then((r) => r[0]),
        ]);

        await db.transaction(async (tx) => {
          await tx
            .update(residentProfiles)
            .set({ roomId: newRoomId })
            .where(eq(residentProfiles.id, residentProfileId));
          if (currentProfile.roomId) {
            await tx
              .update(rooms)
              .set({ isOccupied: false })
              .where(eq(rooms.id, currentProfile.roomId));
          }
          await tx
            .update(rooms)
            .set({ isOccupied: true })
            .where(eq(rooms.id, newRoomId));

          await tx.insert(auditLogs).values({
            action: "room_changed",
            entityType: "resident_profile",
            entityId: residentProfileId,
            details: {
              old_room_id: currentProfile.roomId,
              new_room_id: newRoomId,
            },
            userId: auth.userId,
            hostelId: auth.hostelId,
          });
        });

        if (residentUser && oldRoom) {
          const adminIds = await listAdminIds(auth.hostelId);
          await Promise.all(
            adminIds.map((adminId) =>
              roomChanged({
                adminUserId: adminId,
                residentName: residentUser.fullName ?? "A resident",
                oldRoom: `${oldRoom.block} — ${oldRoom.roomNumber}`,
                newRoom: `${newRoom.block} — ${newRoom.roomNumber}`,
                residentId: residentProfileId,
              })
            )
          );
        }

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
    if (error instanceof VisitRuleError) {
      return json({ error: error.message }, { status: error.status });
    }
    console.error("Admin CRUD error:", error);
    return json({ error: pgMessage(error) }, { status: 500 });
  }
}
