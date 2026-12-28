/** When a visitor may enter. Pure date rules, shared by every entry path. */

/** Max visitors one resident may host at the same time. */
export const MAX_ACTIVE_VISITS = 4;

/** A visit without an end date lasts one day from its start. */
const DEFAULT_LENGTH_MS = 24 * 60 * 60 * 1000;
/** Visitors may arrive this long before the visit starts. */
const EARLY_ARRIVAL_MS = 60 * 60 * 1000;

export function visitWindow(start: Date, end: Date | null) {
  return {
    opensAt: new Date(start.getTime() - EARLY_ARRIVAL_MS),
    closesAt: end ?? new Date(start.getTime() + DEFAULT_LENGTH_MS),
  };
}

/** Returns an error message when entry is not allowed at `now`, else null. */
export function checkVisitWindow(
  start: Date,
  end: Date | null,
  now: Date = new Date()
): string | null {
  const { opensAt, closesAt } = visitWindow(start, end);
  if (now < opensAt) return "This visit has not started yet";
  if (now >= closesAt) return "This visit has expired";
  return null;
}
