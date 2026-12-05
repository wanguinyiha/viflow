import { NextRequest } from "next/server";
import { eq, sql } from "drizzle-orm";
import { requireUser } from "@/lib/api-auth";
import { json, pgMessage } from "@/lib/api-response";
import { db } from "@/lib/db";
import {
  auditLogs,
  invitations,
  visitLogs,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import { createNotification } from "@/lib/notifications";
import {
  checkInvitationEntry,
  checkInvitationTransition,
  checkVisitTransition,
} from "@/lib/state-machine";
import { sameHostel } from "@/lib/tenancy";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

/**
 * Guard gate flows: check-in (existing visit or invitation fallback),
 * check-out, deny, and decline. Each action writes visits/visit_logs/
 * audit_logs in one transaction, then notifies the resident with the exact
 * payload the verify/active pages used to POST client-side.
 */
export async function POST(request: NextRequest) {
  const auth = await requireUser(["guard", "admin"]);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const { action, ...data } = body as Row & { action: string };
    const guardId = auth.userId;

    switch (action) {
      case "check_in_visit": {
        const { visitId } = data as { visitId?: string };
        if (!visitId) return json({ error: "visitId required" }, { status: 400 });

        const [visit] = await db
          .select({
            id: visits.id,
            status: visits.status,
            hostelId: visits.hostelId,
            visitCode: visits.visitCode,
            residentId: visits.residentId,
            visitorName: visitorProfiles.fullName,
          })
          .from(visits)
          .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
          .where(eq(visits.id, visitId))
          .limit(1);
        if (!visit) return json({ error: "Visit not found" }, { status: 404 });
        if (!sameHostel(auth.hostelId, visit.hostelId)) {
          return json({ error: "Visit not found" }, { status: 404 });
        }
        if (visit.status === "checked_in") {
          return json({ error: "Visitor is already checked in" }, { status: 400 });
        }
        const checkInViolation = checkVisitTransition(visit.status, "checked_in");
        if (checkInViolation) {
          return json({ error: checkInViolation }, { status: 409 });
        }

        const now = new Date();
        const visitorName = visit.visitorName ?? "A visitor";

        await db.transaction(async (tx) => {
          await tx
            .update(visits)
            .set({ status: "checked_in", checkedInAt: now, updatedAt: now })
            .where(eq(visits.id, visitId));
          await tx.insert(visitLogs).values({
            visitId,
            action: "checked_in",
            performedBy: guardId,
          });
          await tx.insert(auditLogs).values({
            userId: guardId,
            action: "visit_checked_in",
            entityType: "visit",
            entityId: visitId,
            details: { visit_code: visit.visitCode, visitor_name: visitorName },
            hostelId: auth.hostelId,
          });
        });

        if (visit.residentId) {
          await createNotification({
            userId: visit.residentId,
            title: "Visitor Checked In",
            message: `${visitorName} has been checked in at your room.`,
            type: "visit_approved",
            kind: "notification",
            entityType: "visit",
            entityId: visitId,
            link: "/dashboard/resident/active",
          });
        }

        return json({ success: true });
      }

      case "check_in_from_invitation": {
        const { invitationId, visitorId } = data as {
          invitationId?: string;
          visitorId?: string;
        };
        if (!invitationId) {
          return json({ error: "invitationId required" }, { status: 400 });
        }

        const [inv] = await db
          .select()
          .from(invitations)
          .where(eq(invitations.id, invitationId))
          .limit(1);
        if (!inv) return json({ error: "Invitation not found" }, { status: 404 });
        if (!sameHostel(auth.hostelId, inv.hostelId)) {
          return json({ error: "Invitation not found" }, { status: 404 });
        }
        const entryViolation = checkInvitationEntry(inv.status);
        if (entryViolation) {
          return json({ error: entryViolation }, { status: 409 });
        }

        // Resolve the visitor: explicit id, the invitation's FK, then email.
        let visitor: { id: string; fullName: string | null } | undefined;
        if (visitorId) {
          const [row] = await db
            .select({ id: visitorProfiles.id, fullName: visitorProfiles.fullName })
            .from(visitorProfiles)
            .where(eq(visitorProfiles.id, visitorId))
            .limit(1);
          visitor = row;
        } else if (inv.visitorId) {
          const [row] = await db
            .select({ id: visitorProfiles.id, fullName: visitorProfiles.fullName })
            .from(visitorProfiles)
            .where(eq(visitorProfiles.id, inv.visitorId))
            .limit(1);
          visitor = row;
        } else if (inv.visitorEmail) {
          const [row] = await db
            .select({ id: visitorProfiles.id, fullName: visitorProfiles.fullName })
            .from(visitorProfiles)
            .where(
              sql`lower(${visitorProfiles.email}) = lower(${inv.visitorEmail})`
            )
            .limit(1);
          visitor = row;
        }

        if (!visitor) {
          return json(
            { error: "This visitor has not registered yet." },
            { status: 400 }
          );
        }

        const now = new Date();
        const visitorName = visitor.fullName ?? inv.visitorName ?? "A visitor";

        const visitId = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(visits)
            .values({
              invitationId: inv.id,
              visitCode: inv.visitCode,
              visitorId: visitor!.id,
              residentId: inv.residentId,
              roomId: inv.roomId,
              hostelId: inv.hostelId,
              status: "checked_in",
              checkedInAt: now,
            })
            .returning({ id: visits.id });

          await tx.insert(visitLogs).values({
            visitId: created.id,
            action: "checked_in",
            performedBy: guardId,
          });
          await tx.insert(auditLogs).values({
            userId: guardId,
            action: "visit_checked_in",
            entityType: "visit",
            entityId: created.id,
            details: { visit_code: inv.visitCode, visitor_name: visitorName },
            hostelId: auth.hostelId,
          });
          return created.id;
        });

        if (inv.residentId) {
          await createNotification({
            userId: inv.residentId,
            title: "Visitor Checked In",
            message: `${visitorName} has been checked in at your room.`,
            type: "visit_approved",
            kind: "notification",
            entityType: "visit",
            entityId: visitId,
            link: "/dashboard/resident/active",
          });
        }

        return json({ success: true, visit_id: visitId });
      }

      case "check_out_visit": {
        const { visitId } = data as { visitId?: string };
        if (!visitId) return json({ error: "visitId required" }, { status: 400 });

        const [visit] = await db
          .select({
            id: visits.id,
            status: visits.status,
            hostelId: visits.hostelId,
            visitCode: visits.visitCode,
            residentId: visits.residentId,
            visitorName: visitorProfiles.fullName,
          })
          .from(visits)
          .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
          .where(eq(visits.id, visitId))
          .limit(1);
        if (!visit) return json({ error: "Visit not found" }, { status: 404 });
        if (!sameHostel(auth.hostelId, visit.hostelId)) {
          return json({ error: "Visit not found" }, { status: 404 });
        }
        const checkOutViolation = checkVisitTransition(visit.status, "checked_out");
        if (checkOutViolation) {
          return json({ error: checkOutViolation }, { status: 409 });
        }

        const now = new Date();
        const visitorName = visit.visitorName ?? "A visitor";

        await db.transaction(async (tx) => {
          await tx
            .update(visits)
            .set({ status: "checked_out", checkedOutAt: now, updatedAt: now })
            .where(eq(visits.id, visitId));
          await tx.insert(visitLogs).values({
            visitId,
            action: "checked_out",
            performedBy: guardId,
          });
          await tx.insert(auditLogs).values({
            userId: guardId,
            action: "visit_checked_out",
            entityType: "visit",
            entityId: visitId,
            details: { visit_code: visit.visitCode, visitor_name: visitorName },
            hostelId: auth.hostelId,
          });
        });

        if (visit.residentId) {
          await createNotification({
            userId: visit.residentId,
            title: "Visitor Checked Out",
            message: `${visitorName} has checked out.`,
            type: "visit_checked_out",
            kind: "notification",
            entityType: "visit",
            entityId: visitId,
            link: "/dashboard/resident/history",
          });
        }

        return json({ success: true });
      }

      case "deny_visit": {
        const { visitId } = data as { visitId?: string };
        if (!visitId) return json({ error: "visitId required" }, { status: 400 });

        const [visit] = await db
          .select({
            id: visits.id,
            status: visits.status,
            hostelId: visits.hostelId,
            visitCode: visits.visitCode,
            residentId: visits.residentId,
            visitorName: visitorProfiles.fullName,
          })
          .from(visits)
          .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
          .where(eq(visits.id, visitId))
          .limit(1);
        if (!visit) return json({ error: "Visit not found" }, { status: 404 });
        if (!sameHostel(auth.hostelId, visit.hostelId)) {
          return json({ error: "Visit not found" }, { status: 404 });
        }
        const denyViolation = checkVisitTransition(visit.status, "denied");
        if (denyViolation) {
          return json({ error: denyViolation }, { status: 409 });
        }

        const visitorName = visit.visitorName ?? "A visitor";

        await db.transaction(async (tx) => {
          await tx
            .update(visits)
            .set({ status: "denied", updatedAt: new Date() })
            .where(eq(visits.id, visitId));
          await tx.insert(visitLogs).values({
            visitId,
            action: "denied",
            performedBy: guardId,
          });
          await tx.insert(auditLogs).values({
            userId: guardId,
            action: "visit_denied",
            entityType: "visit",
            entityId: visitId,
            details: { visit_code: visit.visitCode, visitor_name: visitorName },
            hostelId: auth.hostelId,
          });
        });

        if (visit.residentId) {
          await createNotification({
            userId: visit.residentId,
            title: "Visitor Denied",
            message: `${visitorName} was denied entry.`,
            type: "visit_denied",
            kind: "alert",
            entityType: "visit",
            entityId: visitId,
            link: "/dashboard/resident/active",
          });
        }

        return json({ success: true });
      }

      case "decline_invitation": {
        const { invitationId } = data as { invitationId?: string };
        if (!invitationId) {
          return json({ error: "invitationId required" }, { status: 400 });
        }

        const [inv] = await db
          .select({
            id: invitations.id,
            status: invitations.status,
            hostelId: invitations.hostelId,
            visitCode: invitations.visitCode,
            residentId: invitations.residentId,
            visitorName: invitations.visitorName,
            visitorProfileName: visitorProfiles.fullName,
          })
          .from(invitations)
          .leftJoin(visitorProfiles, eq(invitations.visitorId, visitorProfiles.id))
          .where(eq(invitations.id, invitationId))
          .limit(1);
        if (!inv) return json({ error: "Invitation not found" }, { status: 404 });
        if (!sameHostel(auth.hostelId, inv.hostelId)) {
          return json({ error: "Invitation not found" }, { status: 404 });
        }
        const declineViolation = checkInvitationTransition(inv.status, "declined");
        if (declineViolation) {
          return json({ error: declineViolation }, { status: 409 });
        }

        const visitorName =
          inv.visitorProfileName ?? inv.visitorName ?? "A visitor";

        await db.transaction(async (tx) => {
          await tx
            .update(invitations)
            .set({ status: "declined", updatedAt: new Date() })
            .where(eq(invitations.id, invitationId));
          await tx.insert(auditLogs).values({
            userId: guardId,
            action: "invitation_declined",
            entityType: "invitation",
            entityId: invitationId,
            details: { visit_code: inv.visitCode, visitor_name: visitorName },
            hostelId: auth.hostelId,
          });
        });

        if (inv.residentId) {
          await createNotification({
            userId: inv.residentId,
            title: "Visitor Denied",
            message: `${visitorName} was denied entry.`,
            type: "visit_denied",
            kind: "alert",
            entityType: "invitation",
            entityId: invitationId,
            link: "/dashboard/resident/active",
          });
        }

        return json({ success: true });
      }

      default:
        return json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (error) {
    console.error("Guard CRUD error:", error);
    return json({ error: pgMessage(error) }, { status: 500 });
  }
}
