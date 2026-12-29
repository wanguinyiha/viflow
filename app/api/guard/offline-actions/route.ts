import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { listAdminIds } from "@/lib/admin-users";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import { auditLogs, invitations, visits } from "@/lib/db/schema";
import { formatDateTime, formatTime } from "@/lib/hostel-time";
import { createNotification, createNotifications } from "@/lib/notifications";
import { checkInvitationEntry, checkVisitTransition } from "@/lib/state-machine";
import { hostelScope } from "@/lib/tenancy";
import {
  assertAllowed,
  lockInvitation,
  lockResidentSlots,
  lockVisit,
  moveVisit,
  VisitRuleError,
  type Tx,
} from "@/lib/visit-rules";
import { checkVisitWindow } from "@/lib/visit-window";
import { alertAdmins, matchInvitation, recordDifferentPerson } from "@/lib/watchlist";
import { reportError } from "@/lib/report-error";

const actionSchema = z.object({
  action: z.enum(["check_in", "check_out"]),
  visitId: z.uuid(),
  // How long ago it happened, not when: the clock of the device may be wrong.
  confirmedDifferent: z.boolean().optional(),
  ageMs: z.number().int().min(0).max(7 * 24 * 60 * 60 * 1000),
});

/** Two reports of one event may differ this much, because of slow connections. */
const SAME_EVENT_MS = 2 * 60 * 1000;
const sameEvent = (stored: Date | null, at: Date) =>
  !!stored && Math.abs(stored.getTime() - at.getTime()) <= SAME_EVENT_MS;

/**
 * Saves something a guard already did at the gate without a connection. It is
 * judged by the rules of the moment it happened. When it cannot be saved, for
 * example because the visit was cancelled meanwhile, the admins are told: the
 * person did walk in or out, so it must not disappear silently.
 */
export async function POST(request: Request) {
  const auth = await requireUser(["guard", "admin"]);
  if (!auth.ok) return auth.response;
  const { hostelId, userId: guardId } = auth;

  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid offline action" }, { status: 400 });
  const { action, visitId, ageMs, confirmedDifferent } = parsed.data;
  const at = new Date(Date.now() - ageMs);
  const mine = and(eq(visits.id, visitId), hostelScope(hostelId, visits.hostelId));

  const [target] = await db
    .select({
      code: visits.visitCode,
      residentId: visits.residentId,
      invitationId: visits.invitationId,
    })
    .from(visits)
    .where(mine)
    .limit(1);
  if (!target) return json({ result: "refused", reason: "Visit not found" });

  try {
    const visitorName = await db.transaction(async (tx) => {
      await lockResidentSlots(tx, target.residentId);
      const invitation = await lockInvitation(tx, eq(invitations.id, target.invitationId));
      const visit = await lockVisit(tx, mine);

      // The first attempt was saved, but the device never heard back.
      const done = action === "check_in" ? visit.checkedInAt : visit.checkedOutAt;
      if (sameEvent(done, at)) return null;

      if (action === "check_in") await checkIn(tx, invitation, visit);
      else await checkOut(tx, visit);
      await tx.insert(auditLogs).values({
        userId: guardId,
        action: action === "check_in" ? "visit_checked_in" : "visit_checked_out",
        entityType: "visit",
        entityId: visitId,
        details: {
          visit_code: visit.visitCode,
          visitor_name: visit.visitorName,
          recorded_offline_at: at.toISOString(),
        },
        hostelId,
      });
      return visit.visitorName;
    });

    if (visitorName) {
      const inward = action === "check_in";
      await createNotification({
        userId: target.residentId,
        title: inward ? "Visitor Checked In" : "Visitor Checked Out",
        message: `${visitorName} was checked ${inward ? "in" : "out"} at ${formatTime(at)}. The gate had no connection then.`,
        type: inward ? "visit_approved" : "visit_checked_out",
        entityType: "visit",
        entityId: visitId,
        link: inward ? "/dashboard/resident/active" : "/dashboard/resident/history",
      });
      if (inward) await checkWatchlist(target.invitationId, target.code);
    }
    return json({ result: "saved" });
  } catch (error) {
    if (error instanceof VisitRuleError) {
      await reportRefusal(error.message);
      return json({ result: "refused", reason: error.message });
    }
    reportError("Offline action error", error);
    return json({ error: "Internal server error" }, { status: 500 });
  }

  /** They are already inside, so this can only tell the admins. */
  async function checkWatchlist(invitationId: string, visitCode: string) {
    const match = await matchInvitation(db, hostelId, invitationId);
    if (!match) return;
    if (match.level === "possible" && confirmedDifferent) {
      await recordDifferentPerson(db, { hostelId, guardId, invitationId, visitCode }, match);
    } else {
      await alertAdmins(hostelId, match, visitCode, "entered_offline");
    }
  }

  async function checkIn(
    tx: Tx,
    invitation: Awaited<ReturnType<typeof lockInvitation>>,
    visit: Awaited<ReturnType<typeof lockVisit>>
  ) {
    // The hourly clean-up may have called it expired before this news arrived.
    const lapsed = visit.status === "expired" && invitation.status === "expired";
    const visitStatus = lapsed ? "authorized" : visit.status;
    assertAllowed(checkVisitTransition(visitStatus, "checked_in"));
    assertAllowed(checkInvitationEntry(lapsed ? "accepted" : invitation.status));
    assertAllowed(checkVisitWindow(invitation.visitStart, invitation.visitEnd, at));
    // The visitor limit is not checked: refusing now would not undo the entry.
    if (lapsed) {
      await tx
        .update(invitations)
        .set({ status: "accepted" })
        .where(eq(invitations.id, invitation.id));
    }
    await moveVisit(
      tx,
      { id: visit.id, status: visitStatus },
      "checked_in",
      { action: "checked_in", performedBy: guardId, notes: "Recorded offline" },
      at
    );
  }

  async function checkOut(tx: Tx, visit: Awaited<ReturnType<typeof lockVisit>>) {
    if (visit.checkedInAt && at < visit.checkedInAt) {
      throw new VisitRuleError("The visitor was checked in again after this check-out");
    }
    await moveVisit(
      tx,
      visit,
      "checked_out",
      { action: "checked_out", performedBy: guardId, notes: "Recorded offline" },
      at
    );
  }

  async function reportRefusal(reason: string) {
    const what = action === "check_in" ? "check-in" : "check-out";
    await db.insert(auditLogs).values({
      userId: guardId,
      action: "offline_action_refused",
      entityType: "visit",
      entityId: visitId,
      details: { action, visit_code: target.code, recorded_offline_at: at.toISOString(), reason },
      hostelId,
    });
    await createNotifications(
      (await listAdminIds(hostelId)).map((userId) => ({
        userId,
        title: "Offline check needs attention",
        message: `A ${what} with code ${target.code} on ${formatDateTime(at)}, made without a connection, could not be saved: ${reason.replace(/\.$/, "")}.`,
        type: "offline_action_refused",
        kind: "alert" as const,
        entityType: "visit" as const,
        entityId: visitId,
        link: "/dashboard/admin/visits",
      }))
    );
  }
}
