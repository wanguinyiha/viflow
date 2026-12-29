import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { invitations, visits, visitorProfiles } from "@/lib/db/schema";
import { INVITATION_ENTRY_STATES } from "@/lib/state-machine";
import { hostelScope } from "@/lib/tenancy";
import { invitationClosesAt } from "@/lib/visit-rules";

/** The two photos a visitor can send, and where each one is kept. */
export const PHOTO_KINDS = {
  "id-documents": { column: visitorProfiles.idDocumentUrl, viewed: "id_document_viewed" },
  "visitor-photos": { column: visitorProfiles.photoUrl, viewed: "visitor_photo_viewed" },
} as const;

export type PhotoKind = keyof typeof PHOTO_KINDS;

/**
 * Visitors a guard has in front of them: inside now, or allowed to enter now.
 * Outside that time a guard has no reason to look at anybody's ID.
 */
export function visitorAtGate(hostelId: string | null | undefined): SQL {
  return inArray(
    visitorProfiles.id,
    db
      .select({ id: visits.visitorId })
      .from(visits)
      .innerJoin(invitations, eq(invitations.id, visits.invitationId))
      .where(
        and(
          hostelScope(hostelId, visits.hostelId),
          or(
            eq(visits.status, "checked_in"),
            and(
              inArray(visits.status, ["pending", "authorized"]),
              inArray(invitations.status, [...INVITATION_ENTRY_STATES]),
              // The SQL twin of visitWindow(): an hour early until it closes.
              sql`${invitations.visitStart} - interval '1 hour' <= now()`,
              sql`${invitationClosesAt} > now()`
            )
          )
        )
      )
  );
}

/**
 * What a guard needs to compare a visitor with their ID. It never contains the
 * ID number, and the computer's reading is only a hint: the guard decides.
 */
export function idCheck(visitor: typeof visitorProfiles.$inferSelect) {
  const { idDocumentUrl, photoUrl, aiFlags, aiConfidenceScore } = visitor;
  const status = !idDocumentUrl
    ? "no_photo"
    : aiFlags.includes("ocr_failed")
      ? "failed"
      : aiConfidenceScore === null
        ? "not_read"
        : "read";
  return {
    selfie_url: photoUrl,
    id_document_url: idDocumentUrl,
    ocr: {
      status,
      confidence_score: idDocumentUrl && aiConfidenceScore !== null ? Number(aiConfidenceScore) : null,
      flags: idDocumentUrl ? aiFlags : [],
    },
  };
}

export type IdCheck = ReturnType<typeof idCheck>;
