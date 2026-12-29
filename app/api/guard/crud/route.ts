import { NextRequest } from "next/server";
import { and, eq, sql } from "drizzle-orm";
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
import { checkVisitTransition } from "@/lib/state-machine";
import { hostelScope } from "@/lib/tenancy";
import {
  assertAllowed,
  assertRoomInside,
  closeInvitation,
  entryError,
  lockInvitation,
  lockResidentSlots,
  lockVisit,
  moveVisit,
  VisitRuleError,
  type Tx,
} from "@/lib/visit-rules";
import { alertAdmins, assertNotListed, matchInvitation } from "@/lib/watchlist";
import { reportError } from "@/lib/report-error";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

/**
 * Guard gate flows: check-in (existing visit or invitation fallback),
 * check-out, deny, and decline. Each action locks its rows, checks the rules
 * and writes visits/visit_logs/audit_logs in one transaction (see
 * lib/visit-rules.ts), then notifies the resident.
 */
export async function POST(request: NextRequest) {
  const auth = await requireUser(["guard", "admin"]);
  if (!auth.ok) return auth.response;

  const guardId = auth.userId;
  const hostelId = auth.hostelId;

  const inHostel = {
    visit: (id: string) => and(eq(visits.id, id), hostelScope(hostelId, visits.hostelId)),
    invitation: (id: string) =>
      and(eq(invitations.id, id), hostelScope(hostelId, invitations.hostelId)),
  };

  function audit(
    tx: Tx,
    action: string,
    entityType: "visit" | "invitation",
    entityId: string,
    visitCode: string,
    visitorName: string
  ) {
    return tx.insert(auditLogs).values({
      userId: guardId,
      action,
      entityType,
      entityId,
      details: { visit_code: visitCode, visitor_name: visitorName },
      hostelId,
    });
  }

  /** The watchlist is never mentioned to the resident, only to the admins. */
  async function alertIfListed(invitationId: string, visitCode: string) {
    const match = await matchInvitation(db, hostelId, invitationId);
    if (match) await alertAdmins(hostelId, match, visitCode, "denied");
  }

  function notifyCheckedIn(residentId: string, visitorName: string, visitId: string) {
    return createNotification({
      userId: residentId,
      title: "Visitor Checked In",
      message: `${visitorName} has been checked in at your room.`,
      type: "visit_approved",
      kind: "notification",
      entityType: "visit",
      entityId: visitId,
      link: "/dashboard/resident/active",
    });
  }

  try {
    const body = await request.json();
    const { action, ...data } = body as Row & { action: string };

    switch (action) {
      case "check_in_visit": {
        const { visitId, confirmedDifferent } = data as {
          visitId?: string;
          confirmedDifferent?: unknown;
        };
        if (!visitId) return json({ error: "visitId required" }, { status: 400 });

        const [target] = await db
          .select({ invitationId: visits.invitationId, residentId: visits.residentId })
          .from(visits)
          .where(inHostel.visit(visitId))
          .limit(1);
        if (!target) return json({ error: "Visit not found" }, { status: 404 });

        const visit = await db.transaction(async (tx) => {
          await lockResidentSlots(tx, target.residentId);
          const invitation = await lockInvitation(tx, eq(invitations.id, target.invitationId));
          const locked = await lockVisit(tx, inHostel.visit(visitId));
          if (locked.status === "checked_in") {
            throw new VisitRuleError("Visitor is already checked in", 400);
          }
          assertAllowed(checkVisitTransition(locked.status, "checked_in"));
          assertAllowed(entryError(invitation));
          await assertRoomInside(tx, locked.residentId);
          await assertNotListed(
            tx,
            { hostelId, guardId, invitationId: invitation.id, visitCode: locked.visitCode },
            confirmedDifferent === true
          );
          await moveVisit(tx, locked, "checked_in", {
            action: "checked_in",
            performedBy: guardId,
          });
          await audit(
            tx, "visit_checked_in", "visit", visitId, locked.visitCode, locked.visitorName
          );
          return locked;
        });

        await notifyCheckedIn(visit.residentId, visit.visitorName, visitId);
        return json({ success: true });
      }

      case "check_in_from_invitation": {
        const { invitationId, confirmedDifferent } = data as {
          invitationId?: string;
          confirmedDifferent?: unknown;
        };
        if (!invitationId) {
          return json({ error: "invitationId required" }, { status: 400 });
        }

        const [target] = await db
          .select({ residentId: invitations.residentId })
          .from(invitations)
          .where(inHostel.invitation(invitationId))
          .limit(1);
        if (!target) return json({ error: "Invitation not found" }, { status: 404 });

        const result = await db.transaction(async (tx) => {
          await lockResidentSlots(tx, target.residentId);
          const inv = await lockInvitation(tx, inHostel.invitation(invitationId));
          assertAllowed(entryError(inv));

          const [existing] = await tx
            .select({ id: visits.id })
            .from(visits)
            .where(eq(visits.invitationId, inv.id))
            .limit(1);
          if (existing) {
            throw new VisitRuleError("This invitation has already been used");
          }

          // The visitor comes from the invitation, never from the client.
          const [visitor] = await tx
            .select({ id: visitorProfiles.id, fullName: visitorProfiles.fullName })
            .from(visitorProfiles)
            .where(
              inv.visitorId
                ? eq(visitorProfiles.id, inv.visitorId)
                : sql`lower(${visitorProfiles.email}) = lower(${inv.visitorEmail})`
            )
            .limit(1);
          if (!visitor) {
            throw new VisitRuleError("This visitor has not registered yet.", 400);
          }

          await assertRoomInside(tx, inv.residentId);
          await assertNotListed(
            tx,
            { hostelId, guardId, invitationId: inv.id, visitCode: inv.visitCode },
            confirmedDifferent === true
          );

          const [created] = await tx
            .insert(visits)
            .values({
              invitationId: inv.id,
              visitCode: inv.visitCode,
              visitorId: visitor.id,
              residentId: inv.residentId,
              roomId: inv.roomId,
              hostelId: inv.hostelId,
              status: "checked_in",
              checkedInAt: new Date(),
            })
            .returning({ id: visits.id });
          await tx.insert(visitLogs).values({
            visitId: created.id,
            action: "checked_in",
            performedBy: guardId,
          });
          await audit(
            tx, "visit_checked_in", "visit", created.id, inv.visitCode, visitor.fullName
          );
          return { visitId: created.id, visitorName: visitor.fullName };
        });

        await notifyCheckedIn(target.residentId, result.visitorName, result.visitId);
        return json({ success: true, visit_id: result.visitId });
      }

      case "check_out_visit": {
        const { visitId } = data as { visitId?: string };
        if (!visitId) return json({ error: "visitId required" }, { status: 400 });

        const visit = await db.transaction(async (tx) => {
          const locked = await lockVisit(tx, inHostel.visit(visitId));
          await moveVisit(tx, locked, "checked_out", {
            action: "checked_out",
            performedBy: guardId,
          });
          await audit(
            tx, "visit_checked_out", "visit", visitId, locked.visitCode, locked.visitorName
          );
          return locked;
        });

        await createNotification({
          userId: visit.residentId,
          title: "Visitor Checked Out",
          message: `${visit.visitorName} has checked out.`,
          type: "visit_checked_out",
          kind: "notification",
          entityType: "visit",
          entityId: visitId,
          link: "/dashboard/resident/history",
        });
        return json({ success: true });
      }

      case "deny_visit": {
        const { visitId } = data as { visitId?: string };
        if (!visitId) return json({ error: "visitId required" }, { status: 400 });

        const visit = await db.transaction(async (tx) => {
          const locked = await lockVisit(tx, inHostel.visit(visitId));
          await moveVisit(tx, locked, "denied", { action: "denied", performedBy: guardId });
          await audit(
            tx, "visit_denied", "visit", visitId, locked.visitCode, locked.visitorName
          );
          return locked;
        });

        await createNotification({
          userId: visit.residentId,
          title: "Visitor Denied",
          message: `${visit.visitorName} was denied entry.`,
          type: "visit_denied",
          kind: "alert",
          entityType: "visit",
          entityId: visitId,
          link: "/dashboard/resident/active",
        });
        await alertIfListed(visit.invitationId, visit.visitCode);
        return json({ success: true });
      }

      case "decline_invitation": {
        const { invitationId } = data as { invitationId?: string };
        if (!invitationId) {
          return json({ error: "invitationId required" }, { status: 400 });
        }

        const { inv, visitorName } = await db.transaction(async (tx) => {
          const inv = await closeInvitation(tx, inHostel.invitation(invitationId), "declined", {
            action: "denied",
            performedBy: guardId,
          });
          const [visitor] = inv.visitorId
            ? await tx
                .select({ fullName: visitorProfiles.fullName })
                .from(visitorProfiles)
                .where(eq(visitorProfiles.id, inv.visitorId))
            : [];
          const visitorName = visitor?.fullName ?? inv.visitorName ?? "A visitor";
          await audit(
            tx, "invitation_declined", "invitation", inv.id, inv.visitCode, visitorName
          );
          return { inv, visitorName };
        });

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
        await alertIfListed(inv.id, inv.visitCode);
        return json({ success: true });
      }

      default:
        return json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof VisitRuleError) {
      return json({ error: error.message }, { status: error.status });
    }
    reportError("Guard CRUD error", error);
    return json({ error: pgMessage(error) }, { status: 500 });
  }
}
