import { invitationStatus, visitStatus } from "@/lib/db/schema";

export type VisitStatus = (typeof visitStatus.enumValues)[number];
export type InvitationStatus = (typeof invitationStatus.enumValues)[number];

/**
 * Allowed visit lifecycle transitions. Terminal states (checked_out, denied,
 * cancelled, expired) have no outgoing edges. Fail-closed: any status missing
 * from this table is treated as a violation.
 */
export const VISIT_TRANSITIONS: Readonly<
  Record<VisitStatus, readonly VisitStatus[]>
> = {
  pending: ["authorized", "checked_in", "denied", "cancelled", "expired"],
  authorized: ["checked_in", "denied", "cancelled", "expired"],
  checked_in: ["checked_out", "denied"],
  checked_out: [],
  cancelled: [],
  expired: [],
  denied: [],
};

/** Allowed invitation lifecycle transitions. */
export const INVITATION_TRANSITIONS: Readonly<
  Record<InvitationStatus, readonly InvitationStatus[]>
> = {
  pending: ["accepted", "declined", "cancelled", "expired"],
  accepted: ["declined", "cancelled", "expired"],
  declined: [],
  cancelled: [],
  expired: [],
};

/**
 * Invitation states from which a guard may admit the visitor (check in).
 * Distinct from the transition table: check-in creates a visit rather than
 * moving the invitation itself.
 */
export const INVITATION_ENTRY_STATES: readonly InvitationStatus[] = [
  "pending",
  "accepted",
];

function check(
  table: Readonly<Record<string, readonly string[]>>,
  from: string,
  to: string
): string | null {
  const allowed = table[from];
  if (!allowed) {
    return `Unknown status "${from}" (cannot transition to "${to}")`;
  }
  if (!allowed.includes(to)) {
    return `Cannot transition from "${from}" to "${to}"`;
  }
  return null;
}

/** Returns an error message when the visit transition is illegal, else null. */
export function checkVisitTransition(
  from: VisitStatus | string,
  to: VisitStatus
): string | null {
  return check(VISIT_TRANSITIONS, from, to);
}

/** Returns an error message when the invitation transition is illegal, else null. */
export function checkInvitationTransition(
  from: InvitationStatus | string,
  to: InvitationStatus
): string | null {
  return check(INVITATION_TRANSITIONS, from, to);
}

/** Returns an error message unless the invitation may admit a visitor, else null. */
export function checkInvitationEntry(
  from: InvitationStatus | string
): string | null {
  if (!INVITATION_ENTRY_STATES.includes(from as InvitationStatus)) {
    return `Cannot enter on an invitation with status "${from}"`;
  }
  return null;
}
