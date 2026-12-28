import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  invitations,
  residentProfiles,
  rooms,
  visitLogs,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import {
  checkInvitationEntry,
  checkInvitationTransition,
  checkVisitTransition,
  INVITATION_ENTRY_STATES,
  type VisitStatus,
} from "@/lib/state-machine";
import { checkVisitWindow, MAX_ACTIVE_VISITS, visitWindow } from "@/lib/visit-window";

/**
 * Transactional visit rules. Every status change reads its row with
 * FOR UPDATE and re-checks it, so two simultaneous requests cannot both pass.
 * Locks are always taken in this order to avoid deadlocks:
 * resident -> invitation -> visit.
 */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Thrown inside a transaction to roll it back; routes turn it into a response. */
export class VisitRuleError extends Error {
  constructor(
    message: string,
    readonly status: number = 409
  ) {
    super(message);
  }
}

/** SQL twin of visitWindow().closesAt for the invitations table. */
export const invitationClosesAt = sql`coalesce(${invitations.visitEnd}, ${invitations.visitStart} + interval '24 hours')`;

/** Serialises everything that counts or uses a resident's visitor slots. */
export async function lockResidentSlots(tx: Tx, residentId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${residentId}, 0))`);
}

/**
 * Returns the resident's own room, and refuses anyone who is not an active
 * resident of it. Call it with the slots locked: a resident who is being
 * removed at the same moment can then not slip in one more invitation.
 */
export async function assertLivesIn(tx: Tx, residentId: string, roomId: string) {
  const [home] = await tx
    .select({ id: rooms.id, hostelId: rooms.hostelId, status: residentProfiles.status })
    .from(residentProfiles)
    .innerJoin(rooms, eq(rooms.id, residentProfiles.roomId))
    .where(eq(residentProfiles.userId, residentId))
    .limit(1);
  if (home?.id !== roomId) throw new VisitRuleError("Invalid room", 400);
  if (home.status !== "active") {
    throw new VisitRuleError(
      "Your residency must be active before you can invite visitors.",
      403
    );
  }
  return home;
}

/** Refuses a new invitation when its dates already hold the maximum. */
export async function assertSlotForDates(
  tx: Tx,
  residentId: string,
  start: Date,
  end: Date | null
) {
  const { closesAt } = visitWindow(start, end);
  const [row] = await tx
    .select({ value: sql<number>`count(*)::int` })
    .from(invitations)
    .leftJoin(visits, eq(visits.invitationId, invitations.id))
    .where(
      and(
        eq(invitations.residentId, residentId),
        sql`${invitations.visitStart} < ${closesAt.toISOString()}::timestamptz`,
        // Someone still inside occupies a slot past their planned end.
        sql`(case when ${visits.status} = 'checked_in'
              then greatest(${invitationClosesAt}, now())
              else ${invitationClosesAt} end) > ${start.toISOString()}::timestamptz`,
        sql`(${visits.status} in ('pending', 'authorized', 'checked_in')
             or (${visits.id} is null and ${inArray(invitations.status, [...INVITATION_ENTRY_STATES])}))`
      )
    );
  if ((row?.value ?? 0) >= MAX_ACTIVE_VISITS) {
    throw new VisitRuleError(
      `You already have ${MAX_ACTIVE_VISITS} visitors for these dates.`,
      400
    );
  }
}

/** Refuses check-in when the resident already hosts the maximum. */
export async function assertRoomInside(tx: Tx, residentId: string) {
  const [row] = await tx
    .select({ value: sql<number>`count(*)::int` })
    .from(visits)
    .where(and(eq(visits.residentId, residentId), eq(visits.status, "checked_in")));
  if ((row?.value ?? 0) >= MAX_ACTIVE_VISITS) {
    throw new VisitRuleError(
      `This resident already has ${MAX_ACTIVE_VISITS} visitors inside`
    );
  }
}

/** Locks an invitation matching `where`; throws 404 when there is none. */
export async function lockInvitation(tx: Tx, where: SQL | undefined) {
  const [row] = await tx.select().from(invitations).where(where).limit(1).for("update");
  if (!row) throw new VisitRuleError("Invitation not found", 404);
  return row;
}

/** Locks a visit matching `where`; throws 404 when there is none. */
export async function lockVisit(tx: Tx, where: SQL | undefined) {
  const [row] = await tx
    .select({
      id: visits.id,
      status: visits.status,
      visitCode: visits.visitCode,
      invitationId: visits.invitationId,
      residentId: visits.residentId,
      checkedInAt: visits.checkedInAt,
      checkedOutAt: visits.checkedOutAt,
      visitorName: sql<string>`coalesce(${visitorProfiles.fullName}, 'A visitor')`,
    })
    .from(visits)
    .leftJoin(visitorProfiles, eq(visits.visitorId, visitorProfiles.id))
    .where(where)
    .limit(1)
    .for("update", { of: visits });
  if (!row) throw new VisitRuleError("Visit not found", 404);
  return row;
}

/** Why this invitation does not admit anyone right now, or null if it does. */
export function entryError(
  invitation: Pick<
    typeof invitations.$inferSelect,
    "status" | "visitStart" | "visitEnd"
  >
): string | null {
  return (
    checkInvitationEntry(invitation.status) ??
    checkVisitWindow(invitation.visitStart, invitation.visitEnd)
  );
}

export function assertAllowed(violation: string | null) {
  if (violation) throw new VisitRuleError(violation);
}

/** Moves an already locked visit to a new status; `at` is when it really happened. */
export async function moveVisit(
  tx: Tx,
  visit: { id: string; status: VisitStatus },
  to: VisitStatus,
  log: { action: string; performedBy: string; notes?: string },
  at: Date = new Date()
) {
  assertAllowed(checkVisitTransition(visit.status, to));
  await tx
    .update(visits)
    .set({
      status: to,
      updatedAt: new Date(),
      ...(to === "checked_in" && { checkedInAt: at }),
      ...(to === "checked_out" && { checkedOutAt: at }),
    })
    .where(eq(visits.id, visit.id));
  await tx.insert(visitLogs).values({ visitId: visit.id, ...log, createdAt: at });
}

/**
 * Cancels or declines an invitation together with its visit, so the visit
 * code stops working. Refuses once the visitor has actually come in.
 */
export async function closeInvitation(
  tx: Tx,
  where: SQL | undefined,
  to: "cancelled" | "declined",
  log: { action: string; performedBy: string }
) {
  const invitation = await lockInvitation(tx, where);
  assertAllowed(checkInvitationTransition(invitation.status, to));

  const [visit] = await tx
    .select({ id: visits.id, status: visits.status })
    .from(visits)
    // Denied, cancelled and expired visits need no further change.
    .where(
      and(
        eq(visits.invitationId, invitation.id),
        inArray(visits.status, ["pending", "authorized", "checked_in", "checked_out"])
      )
    )
    .for("update");
  if (visit?.status === "checked_in") {
    throw new VisitRuleError("This visitor is already inside. Check them out instead.");
  }
  if (visit?.status === "checked_out") {
    throw new VisitRuleError("This visit has already finished");
  }
  if (visit) await moveVisit(tx, visit, to === "declined" ? "denied" : "cancelled", log);

  await tx
    .update(invitations)
    .set({ status: to, updatedAt: new Date() })
    .where(eq(invitations.id, invitation.id));
  return invitation;
}

/**
 * Cancels everything a resident still has planned, because they are leaving.
 * Visitors already inside are left for the guard to check out. The caller must
 * hold lockResidentSlots, so nobody can be checked in halfway through.
 */
export async function cancelPlannedVisits(tx: Tx, residentId: string, adminId: string) {
  const planned = await tx
    .select({ id: invitations.id, visitorId: invitations.visitorId })
    .from(invitations)
    .leftJoin(visits, eq(visits.invitationId, invitations.id))
    .where(
      and(
        eq(invitations.residentId, residentId),
        inArray(invitations.status, [...INVITATION_ENTRY_STATES]),
        sql`${invitationClosesAt} > now()`,
        sql`(${visits.id} is null or ${visits.status} not in ('checked_in', 'checked_out'))`
      )
    )
    .orderBy(invitations.id);
  for (const { id } of planned) {
    await closeInvitation(tx, eq(invitations.id, id), "cancelled", {
      action: "cancelled_by_admin",
      performedBy: adminId,
    });
  }
  return planned;
}
