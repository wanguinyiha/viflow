import { and, eq, inArray, isNotNull, or, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  invitations,
  profiles,
  residentProfiles,
  rooms,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import { hostelScope } from "@/lib/tenancy";

/**
 * Scopes for tables that have no hostel_id of their own. They are built as
 * `column IN (subquery)` so they work in both db.select() and db.query.
 */
type HostelId = string | null | undefined;

/** Rows whose visit happened in this hostel (logs, reviews, verifications). */
export function visitScope(hostelId: HostelId, visitIdColumn: AnyPgColumn): SQL {
  return inArray(
    visitIdColumn,
    db.select({ id: visits.id }).from(visits).where(hostelScope(hostelId, visits.hostelId))
  );
}

/** Residents whose room is in this hostel. */
export function residentScope(hostelId: HostelId): SQL {
  return inArray(
    residentProfiles.roomId,
    db.select({ id: rooms.id }).from(rooms).where(hostelScope(hostelId, rooms.hostelId))
  );
}

/** Rows owned by a user account of this hostel (notifications). */
export function userScope(hostelId: HostelId, userIdColumn: AnyPgColumn): SQL {
  return inArray(
    userIdColumn,
    db
      .select({ id: profiles.id })
      .from(profiles)
      .where(hostelScope(hostelId, profiles.hostelId))
  );
}

function visitorsLinkedBy(
  visitorIdColumn: AnyPgColumn,
  visitWhere: SQL,
  invitationWhere: SQL
): SQL {
  return or(
    inArray(
      visitorIdColumn,
      db.select({ id: visits.visitorId }).from(visits).where(visitWhere)
    ),
    inArray(
      visitorIdColumn,
      db
        .select({ id: invitations.visitorId })
        .from(invitations)
        .where(and(isNotNull(invitations.visitorId), invitationWhere))
    )
  )!;
}

/**
 * Visitors are not owned by one hostel. A hostel may see a visitor once they
 * have been invited to it or have a visit there.
 */
export function visitorScope(
  hostelId: HostelId,
  visitorIdColumn: AnyPgColumn = visitorProfiles.id
): SQL {
  return visitorsLinkedBy(
    visitorIdColumn,
    hostelScope(hostelId, visits.hostelId),
    hostelScope(hostelId, invitations.hostelId)
  );
}

/** Visitors this resident has personally invited or hosted. */
export function residentVisitorScope(residentId: string): SQL {
  return visitorsLinkedBy(
    visitorProfiles.id,
    eq(visits.residentId, residentId),
    eq(invitations.residentId, residentId)
  );
}
