import { and, eq, exists, inArray, isNotNull, lt, not, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { deliveries, hostels, invitations, visitorProfiles, visits } from "@/lib/db/schema";
import { DEFAULT_ID_PHOTO_DAYS, DELIVERY_RECORD_DAYS } from "@/lib/policy";
import { deleteOldRateLimits } from "@/lib/rate-limit";
import { INVITATION_ENTRY_STATES } from "@/lib/state-machine";
import { removeUpload } from "@/lib/storage";
import { invitationClosesAt } from "@/lib/visit-rules";
import { reportError } from "@/lib/report-error";

/**
 * Housekeeping that the server runs by itself (schedule-cleanup.ts). Every step
 * can safely be repeated, stopped halfway, or run by two servers at once.
 */

const BATCH = 500;

/**
 * Marks invitations nobody used as expired. Entry was already refused once
 * their time was over; this makes the lists and numbers say so too. An
 * invitation whose visitor came, or was turned away, keeps its status.
 */
export async function expireInvitations(): Promise<number> {
  let total = 0;
  for (;;) {
    const count = await db.transaction(async (tx) => {
      const due = await tx
        .select({ id: invitations.id })
        .from(invitations)
        .where(
          and(
            inArray(invitations.status, [...INVITATION_ENTRY_STATES]),
            sql`${invitationClosesAt} <= now()`,
            not(
              exists(
                tx
                  .select({ id: visits.id })
                  .from(visits)
                  .where(
                    and(
                      eq(visits.invitationId, invitations.id),
                      notInArray(visits.status, ["pending", "authorized", "expired"])
                    )
                  )
              )
            )
          )
        )
        .orderBy(invitations.id)
        .limit(BATCH)
        .for("update", { skipLocked: true });
      if (due.length === 0) return 0;

      const ids = due.map((invitation) => invitation.id);
      await tx
        .update(visits)
        .set({ status: "expired" })
        .where(
          and(inArray(visits.invitationId, ids), inArray(visits.status, ["pending", "authorized"]))
        );
      await tx.update(invitations).set({ status: "expired" }).where(inArray(invitations.id, ids));
      return due.length;
    });
    total += count;
    if (count < BATCH) return total;
  }
}

const PHOTOS = [
  {
    kind: "id-documents",
    url: visitorProfiles.idDocumentUrl,
    uploadedAt: visitorProfiles.idDocumentUploadedAt,
    empty: { idDocumentUrl: null, idDocumentUploadedAt: null },
  },
  {
    kind: "visitor-photos",
    url: visitorProfiles.photoUrl,
    uploadedAt: visitorProfiles.photoUploadedAt,
    empty: { photoUrl: null, photoUploadedAt: null },
  },
] as const;

/**
 * Deletes photos of visitors and their IDs that no hostel needs any more. A
 * hostel needs one until its own number of days after the visitor's last visit
 * there (or after the upload, when that is later). Nobody's photo goes while
 * they are inside.
 */
export async function deleteOldPhotos(): Promise<number> {
  let deleted = 0;
  for (const photo of PHOTOS) deleted += await deleteOldPhotosOf(photo);
  return deleted;
}

async function deleteOldPhotosOf(photo: (typeof PHOTOS)[number]): Promise<number> {
  // Older rows only know when they last changed.
  const uploadedAt = sql`coalesce(${photo.uploadedAt}, ${visitorProfiles.updatedAt})`;
  const invitedBy = db
    .select({ id: invitations.id })
    .from(invitations)
    .leftJoin(hostels, eq(hostels.id, invitations.hostelId))
    .leftJoin(visits, eq(visits.invitationId, invitations.id));

  const stillNeeded = or(
    eq(visits.status, "checked_in"),
    sql`greatest(${invitationClosesAt}, ${visits.checkedOutAt}, ${uploadedAt})
        + make_interval(days => coalesce(${hostels.idPhotoDays}, ${DEFAULT_ID_PHOTO_DAYS})) > now()`
  );

  const old = await db
    .select({ id: visitorProfiles.id, url: photo.url })
    .from(visitorProfiles)
    .where(
      and(
        isNotNull(photo.url),
        not(exists(invitedBy.where(and(eq(invitations.visitorId, visitorProfiles.id), stillNeeded)))),
        // Never invited anywhere: no hostel's rule applies, so the default does.
        or(
          sql`${uploadedAt} + make_interval(days => ${DEFAULT_ID_PHOTO_DAYS}) <= now()`,
          exists(
            db
              .select({ id: invitations.id })
              .from(invitations)
              .where(eq(invitations.visitorId, visitorProfiles.id))
          )
        )
      )
    );

  let deleted = 0;
  for (const { id, url } of old) {
    try {
      // The file goes first: if we stop here, the next run finds the row again.
      await removeUpload(photo.kind, url!.split("/").pop()!);
      await db
        .update(visitorProfiles)
        .set(photo.empty)
        // The visitor may have sent a new photo in the meantime.
        .where(and(eq(visitorProfiles.id, id), eq(photo.url, url!)));
      deleted++;
    } catch (error) {
      reportError(`Deleting old photos (${photo.kind})`, error);
    }
  }
  return deleted;
}

/** Deletes the details of couriers who left long ago. Someone still inside stays listed. */
export async function deleteOldDeliveries(): Promise<number> {
  const deleted = await db
    .delete(deliveries)
    .where(lt(deliveries.leftAt, sql`now() - make_interval(days => ${DELIVERY_RECORD_DAYS})`))
    .returning({ id: deliveries.id });
  return deleted.length;
}

export async function runCleanup() {
  const expired = await expireInvitations();
  const photos = await deleteOldPhotos();
  const couriers = await deleteOldDeliveries();
  await deleteOldRateLimits();
  if (expired + photos + couriers > 0) {
    console.info(
      `[cleanup] ${expired} invitations expired, ${photos} photos and ${couriers} deliveries deleted`
    );
  }
}
