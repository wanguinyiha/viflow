import { and, asc, count, desc, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  hostels,
  invitations,
  profiles,
  residencyRequests,
  residentProfiles,
  rooms,
  visits,
} from "@/lib/db/schema";
import { INVITATION_ENTRY_STATES } from "@/lib/state-machine";
import { hostelScope } from "@/lib/tenancy";
import { residentScope } from "@/lib/tenant-scopes";
import { invitationClosesAt, lockResidentSlots, type Tx } from "@/lib/visit-rules";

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
    .select({
      id: rooms.id,
      roomNumber: rooms.roomNumber,
      block: rooms.block,
      capacity: rooms.capacity,
    })
    .from(rooms)
    .where(and(eq(rooms.id, roomId), hostelScope(hostelId, rooms.hostelId)))
    .limit(1)
    .for("update");
  return room;
}

export async function countResidents(tx: Tx, roomId: string): Promise<number> {
  const [row] = await tx
    .select({ value: count() })
    .from(residentProfiles)
    .where(eq(residentProfiles.roomId, roomId));
  return row.value;
}

/** Keeps is_occupied true exactly while someone lives in the room. */
async function syncOccupied(tx: Tx, roomId: string) {
  const isOccupied = (await countResidents(tx, roomId)) > 0;
  await tx.update(rooms).set({ isOccupied }).where(eq(rooms.id, roomId));
}

/** Locks a room and makes sure one more person fits, so two cannot take the last place. */
async function lockRoomWithSpace(tx: Tx, hostelId: string, roomId: string) {
  const room = await lockRoom(tx, hostelId, roomId);
  if (!room) throw new ResidencyError("Room not found", 404);
  if ((await countResidents(tx, roomId)) >= room.capacity) {
    throw new ResidencyError("This room is full.");
  }
  return room;
}

/** Gives a user of this hostel their first room. */
export async function placeInRoom(
  tx: Tx,
  resident: { userId: string; hostelId: string; roomId: string; studentNumber?: string | null }
) {
  const { userId, hostelId, roomId, studentNumber } = resident;
  await lockRoomWithSpace(tx, hostelId, roomId);
  const [added] = await tx
    .insert(residentProfiles)
    .values({ userId, roomId, studentNumber: studentNumber || null, status: "active" })
    .onConflictDoNothing({ target: residentProfiles.userId })
    .returning({ id: residentProfiles.id });
  if (!added) throw new ResidencyError("This resident already has a room.");
  await syncOccupied(tx, roomId);
}

/** Ends a resident's stay. Returns false when they had no room. */
export async function removeFromRoom(tx: Tx, userId: string): Promise<boolean> {
  const [home] = await tx
    .delete(residentProfiles)
    .where(eq(residentProfiles.userId, userId))
    .returning({ roomId: residentProfiles.roomId });
  if (!home) return false;
  // Lock first: a roommate leaving at the same moment must be counted.
  await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, home.roomId)).for("update");
  await syncOccupied(tx, home.roomId);
  return true;
}

/**
 * Moves a resident to another room of the same hostel. Visits they have
 * planned move along, so the guard sends the visitor to the right door.
 */
export async function changeRoom(
  tx: Tx,
  move: { residentProfileId: string; hostelId: string; roomId: string }
) {
  const { residentProfileId, hostelId, roomId } = move;
  const mine = and(eq(residentProfiles.id, residentProfileId), residentScope(hostelId));
  const [resident] = await tx
    .select({ userId: residentProfiles.userId })
    .from(residentProfiles)
    .where(mine)
    .limit(1);
  if (!resident) throw new ResidencyError("Resident not found", 404);
  const { userId } = resident;
  await lockResidentSlots(tx, userId);

  const [home] = await tx
    .select({ roomId: residentProfiles.roomId, fullName: profiles.fullName })
    .from(residentProfiles)
    .innerJoin(profiles, eq(profiles.id, residentProfiles.userId))
    .where(mine)
    .limit(1);
  if (!home) throw new ResidencyError("Resident not found", 404);
  if (home.roomId === roomId) {
    throw new ResidencyError("The resident already lives in this room.", 400);
  }

  // Both rooms, always in the same order, so two swaps cannot block each other.
  await tx
    .select({ id: rooms.id })
    .from(rooms)
    .where(inArray(rooms.id, [home.roomId, roomId]))
    .orderBy(rooms.id)
    .for("update");
  const newRoom = await lockRoomWithSpace(tx, hostelId, roomId);
  const oldRoom = (await lockRoom(tx, hostelId, home.roomId))!;

  await tx.update(residentProfiles).set({ roomId }).where(eq(residentProfiles.id, residentProfileId));
  await syncOccupied(tx, home.roomId);
  await syncOccupied(tx, roomId);
  await tx
    .update(invitations)
    .set({ roomId })
    .where(
      and(
        eq(invitations.residentId, userId),
        inArray(invitations.status, [...INVITATION_ENTRY_STATES]),
        sql`${invitationClosesAt} > now()`,
        // Someone already inside, or gone, was at the old room.
        notExists(
          tx
            .select({ id: visits.id })
            .from(visits)
            .where(
              and(
                eq(visits.invitationId, invitations.id),
                inArray(visits.status, ["checked_in", "checked_out"])
              )
            )
        )
      )
    );
  await tx
    .update(visits)
    .set({ roomId })
    .where(and(eq(visits.residentId, userId), inArray(visits.status, ["pending", "authorized"])));
  return { fullName: home.fullName, oldRoom, newRoom };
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
  const { userId, hostelId } = applicant;
  await lockResidentSlots(tx, userId);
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

  await placeInRoom(tx, applicant);
  await tx.update(profiles).set({ hostelId }).where(eq(profiles.id, userId));
}
