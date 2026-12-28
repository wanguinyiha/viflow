import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { hostels, profiles, residencyRequests, residentProfiles, rooms } from "@/lib/db/schema";
import { hostelScope } from "@/lib/tenancy";
import type { Tx } from "@/lib/visit-rules";

/** A rule the caller should be told about; thrown to roll the transaction back. */
export class ResidencyError extends Error {
  constructor(
    message: string,
    readonly status: number = 409
  ) {
    super(message);
  }
}

export type ResidencyState =
  | { state: "active" }
  | { state: "inactive" }
  | { state: "pending"; hostelName: string; roomNote: string }
  /** No room yet. `rejection` is set when the last request was turned down. */
  | { state: "none"; rejection: { hostelName: string; note: string | null } | null };

/** Where a resident account stands: living here, waiting for approval, or neither. */
export async function getResidencyState(userId: string): Promise<ResidencyState> {
  const [residency] = await db
    .select({ status: residentProfiles.status })
    .from(residentProfiles)
    .where(eq(residentProfiles.userId, userId))
    .limit(1);
  if (residency) return { state: residency.status === "active" ? "active" : "inactive" };

  const [latest] = await db
    .select({
      status: residencyRequests.status,
      roomNote: residencyRequests.roomNote,
      note: residencyRequests.decisionNote,
      hostelName: hostels.name,
    })
    .from(residencyRequests)
    .innerJoin(hostels, eq(hostels.id, residencyRequests.hostelId))
    .where(eq(residencyRequests.userId, userId))
    .orderBy(desc(residencyRequests.createdAt))
    .limit(1);

  if (latest?.status === "pending") {
    return { state: "pending", hostelName: latest.hostelName, roomNote: latest.roomNote };
  }
  return {
    state: "none",
    rejection:
      latest?.status === "rejected" ? { hostelName: latest.hostelName, note: latest.note } : null,
  };
}

/** Hostels a resident may ask to join: their own once they belong to one, else any open one. */
export async function listJoinableHostels(ownHostelId: string | null) {
  return db
    .select({ id: hostels.id, name: hostels.name })
    .from(hostels)
    .where(
      and(eq(hostels.status, "active"), ownHostelId ? eq(hostels.id, ownHostelId) : undefined)
    )
    .orderBy(asc(hostels.name));
}

/** Locks a room of this hostel; undefined when it is missing or elsewhere. */
export async function lockRoom(tx: Tx, hostelId: string | null, roomId: string) {
  const [room] = await tx
    .select({ id: rooms.id, roomNumber: rooms.roomNumber, block: rooms.block })
    .from(rooms)
    .where(and(eq(rooms.id, roomId), hostelScope(hostelId, rooms.hostelId)))
    .limit(1)
    .for("update");
  return room;
}

/** Locks a request to this hostel and refuses it when it was already decided. */
export async function lockPendingRequest(tx: Tx, hostelId: string, requestId: string) {
  const [request] = await tx
    .select()
    .from(residencyRequests)
    .where(and(eq(residencyRequests.id, requestId), eq(residencyRequests.hostelId, hostelId)))
    .limit(1)
    .for("update");
  if (!request) throw new ResidencyError("Request not found", 404);
  if (request.status !== "pending") {
    throw new ResidencyError("This request has already been decided.");
  }
  return request;
}

/**
 * Moves an approved applicant into a room. Only here does a self-registered
 * account join a hostel, so before approval it can see none of its data.
 */
export async function moveIn(
  tx: Tx,
  applicant: { userId: string; hostelId: string; roomId: string; studentNumber: string | null }
) {
  const { userId, hostelId, roomId, studentNumber } = applicant;
  const [user] = await tx
    .select({ role: profiles.role, hostelId: profiles.hostelId })
    .from(profiles)
    .where(and(eq(profiles.id, userId), isNull(profiles.deactivatedAt)))
    .limit(1)
    .for("update");
  if (!user || user.role !== "resident") {
    throw new ResidencyError("This account can no longer become a resident.");
  }
  if (user.hostelId && user.hostelId !== hostelId) {
    throw new ResidencyError("This account already belongs to another hostel.");
  }

  const room = await lockRoom(tx, hostelId, roomId);
  if (!room) throw new ResidencyError("Room not found", 404);

  const taken = await tx
    .select({ userId: residentProfiles.userId })
    .from(residentProfiles)
    .where(eq(residentProfiles.roomId, roomId));
  if (taken.length > 0) throw new ResidencyError("Room is already occupied");

  const [added] = await tx
    .insert(residentProfiles)
    .values({ userId, roomId, studentNumber, status: "active" })
    .onConflictDoNothing({ target: residentProfiles.userId })
    .returning({ id: residentProfiles.id });
  if (!added) throw new ResidencyError("This resident already has a room.");

  await tx.update(profiles).set({ hostelId }).where(eq(profiles.id, userId));
  await tx.update(rooms).set({ isOccupied: true }).where(eq(rooms.id, roomId));
  return room;
}
