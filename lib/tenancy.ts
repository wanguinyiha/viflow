import { eq, isNull, or, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * Tenant visibility rules for the phased multi-tenancy rollout:
 * - an actor without a hostel (super_admin / legacy rows) sees everything
 * - rows tagged with a hostel only match an actor of that same hostel
 * - rows with a NULL hostel stay visible to everyone (pre-migration data)
 */
export function sameHostel(
  actorHostelId: string | null | undefined,
  rowHostelId: string | null | undefined
): boolean {
  if (!actorHostelId || !rowHostelId) return true;
  return actorHostelId === rowHostelId;
}

/** WHERE fragment for hostel-scoped lists; undefined when the actor is unscoped. */
export function hostelScope(
  actorHostelId: string | null | undefined,
  column: AnyPgColumn
): SQL | undefined {
  if (!actorHostelId) return undefined;
  return or(isNull(column), eq(column, actorHostelId));
}
