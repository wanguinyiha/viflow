import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { pool, db } from "@/lib/db";
import {
  hostels,
  invitations,
  notifications,
  profiles,
  residentProfiles,
  rooms,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";

/** Hostel that test rows belong to unless a test overrides hostelId. */
export const TEST_HOSTEL_ID = "11111111-1111-4111-8111-111111111111";

/**
 * Wipe every public table, leaving only the default test hostel. One statement
 * deletes from all of them, because references are checked at its end. It is
 * much faster than TRUNCATE, which makes new files for every table.
 */
export async function resetDb(): Promise<void> {
  const { rows } = await pool.query<{ name: string }>(
    "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'"
  );
  if (rows.length > 0) {
    const deletes = rows.map((table, i) => `t${i} AS (DELETE FROM ${table.name})`);
    await pool.query(`WITH ${deletes.join(", ")} SELECT 1`);
  }
  await db
    .insert(hostels)
    .values({ id: TEST_HOSTEL_ID, name: "Test Hostel", slug: "test-hostel" });
}

export async function createUser(
  overrides: Partial<typeof profiles.$inferInsert> & { role?: string } = {}
) {
  const [row] = await db
    .insert(profiles)
    .values({
      fullName: "Test User",
      email: `user-${randomUUID()}@test.local`,
      role: "visitor",
      // Visitors do not belong to a hostel; everyone else does.
      hostelId: (overrides.role ?? "visitor") === "visitor" ? null : TEST_HOSTEL_ID,
      ...overrides,
    })
    .returning();
  return row;
}

export async function createRoom(
  overrides: Partial<typeof rooms.$inferInsert> = {}
) {
  const [row] = await db
    .insert(rooms)
    .values({
      roomNumber: `T-${randomUUID().slice(0, 4)}`,
      block: "A",
      floor: 1,
      isOccupied: false,
      hostelId: TEST_HOSTEL_ID,
      ...overrides,
    })
    .returning();
  return row;
}

/** A resident user with a room assignment, ready for resident flows. */
export async function createResidentWithRoom() {
  const user = await createUser({ role: "resident", fullName: "Res Test" });
  const room = await createRoom();
  const [rp] = await db
    .insert(residentProfiles)
    .values({ userId: user.id, roomId: room.id, status: "active" })
    .returning();
  await db.update(rooms).set({ isOccupied: true }).where(eq(rooms.id, room.id));
  return { user, room, residentProfile: rp };
}

export async function createVisitor(
  overrides: Partial<typeof visitorProfiles.$inferInsert> = {}
) {
  const user = await createUser({
    role: "visitor",
    fullName: overrides.fullName ?? "Vis Test",
    email: overrides.email ?? `visitor-${randomUUID()}@test.local`,
  });
  const [row] = await db
    .insert(visitorProfiles)
    .values({
      userId: user.id,
      fullName: "Vis Test",
      email: user.email,
      ...overrides,
    })
    .returning();
  return { user, visitor: row };
}

export async function createInvitation(
  overrides: Partial<typeof invitations.$inferInsert> = {}
) {
  const [row] = await db
    .insert(invitations)
    .values({
      visitCode: `VF-${randomUUID().slice(0, 5).toUpperCase()}`,
      residentId: randomUUID(),
      visitorEmail: `invitee-${randomUUID()}@test.local`,
      visitStart: new Date(),
      status: "pending",
      hostelId: TEST_HOSTEL_ID,
      ...overrides,
    } as typeof invitations.$inferInsert)
    .returning();
  return row;
}

export async function createVisit(
  overrides: Partial<typeof visits.$inferInsert> = {}
) {
  const [row] = await db
    .insert(visits)
    .values({
      visitCode: `VF-${randomUUID().slice(0, 5).toUpperCase()}`,
      status: "pending",
      hostelId: TEST_HOSTEL_ID,
      ...overrides,
    } as typeof visits.$inferInsert)
    .returning();
  return row;
}

export async function createNotification(
  overrides: Partial<typeof notifications.$inferInsert> = {}
) {
  const [row] = await db
    .insert(notifications)
    .values({
      userId: randomUUID(),
      title: "Test",
      message: "Message",
      type: "general",
      ...overrides,
    })
    .returning();
  return row;
}
