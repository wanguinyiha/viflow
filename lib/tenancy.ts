import { eq, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * Tenant visibility rules. Both fail closed: an actor without a hostel, or a
 * row without one, never matches.
 */
export function sameHostel(
  actorHostelId: string | null | undefined,
  rowHostelId: string | null | undefined
): boolean {
  return !!actorHostelId && actorHostelId === rowHostelId;
}

/** WHERE fragment for hostel-scoped queries; matches no rows without a hostel. */
export function hostelScope(
  actorHostelId: string | null | undefined,
  column: AnyPgColumn
): SQL {
  return actorHostelId ? eq(column, actorHostelId) : sql`false`;
}
