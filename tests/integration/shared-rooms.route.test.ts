// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { POST } from "@/app/api/admin/crud/route";
import { GET } from "@/app/api/admin/data/route";
import { db } from "@/lib/db";
import { auditLogs, hostels, invitations, residentProfiles, rooms, visits } from "@/lib/db/schema";
import {
  createInvitation,
  createResidentWithRoom,
  createRoom,
  createUser,
  createVisit,
  createVisitor,
  resetDb,
  TEST_HOSTEL_ID,
} from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

async function act(body: Record<string, unknown>) {
  const res = await POST(
    new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) })
  );
  return res.status;
}
const assign = async (roomId: string) => {
  const user = await createUser({ role: "resident" });
  return { user, status: await act({ action: "assign_room", roomId, userId: user.id }) };
};
async function getRoom(id: string) {
  const [room] = await db.select().from(rooms).where(eq(rooms.id, id));
  const residents = await db.select().from(residentProfiles).where(eq(residentProfiles.roomId, id));
  return { ...room, residents };
}

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
  const admin = await createUser({ role: "admin" });
  requireUserMock.mockResolvedValue({
    ok: true, userId: admin.id, role: "admin", hostelId: TEST_HOSTEL_ID,
  });
});

describe("a shared room", () => {
  it("takes residents up to its capacity, through every way in", async () => {
    const room = await createRoom({ capacity: 2 });
    expect((await assign(room.id)).status).toBe(201);
    const create = (email: string) =>
      act({ action: "create_user", email, password: "secret123", fullName: "New", role: "resident", roomId: room.id });
    expect(await create("a@test.local")).toBe(201);

    expect((await assign(room.id)).status).toBe(409);
    expect(await create("b@test.local")).toBe(409);
    const other = await createResidentWithRoom();
    expect(
      await act({ action: "change_room", residentProfileId: other.residentProfile.id, newRoomId: room.id })
    ).toBe(409);
    expect((await getRoom(room.id)).residents).toHaveLength(2);
  });

  it("gives the last place to one of several simultaneous requests", async () => {
    const room = await createRoom({ capacity: 2 });
    await assign(room.id);
    const users = await Promise.all([1, 2, 3].map(() => createUser({ role: "resident" })));
    const statuses = await Promise.all(
      users.map((user) => act({ action: "assign_room", roomId: room.id, userId: user.id }))
    );
    expect(statuses.sort()).toEqual([201, 409, 409]);
    expect((await getRoom(room.id)).residents).toHaveLength(2);
  });

  it("stays occupied until the last resident leaves", async () => {
    const room = await createRoom({ capacity: 3 });
    for (let i = 0; i < 3; i++) await assign(room.id);
    const [first, ...rest] = (await getRoom(room.id)).residents;

    await act({ action: "unassign_room", residentProfileId: first.id });
    expect((await getRoom(room.id)).isOccupied).toBe(true);
    // Both remaining residents leave at the same moment.
    const left = await Promise.all([
      act({ action: "unassign_room", residentProfileId: rest[0].id }),
      act({ action: "deactivate_user", userId: rest[1].userId }),
    ]);
    expect(left).toEqual([200, 200]);
    expect(await getRoom(room.id)).toMatchObject({ isOccupied: false, residents: [] });
  });

  it("lists everyone who lives there", async () => {
    const room = await createRoom({ capacity: 2 });
    await assign(room.id);
    await assign(room.id);
    const res = await GET(new Request("http://localhost/api/admin/data?type=rooms"));
    const [listed] = (await res.json()).rooms;
    expect(listed.capacity).toBe(2);
    expect(listed.resident_profiles).toHaveLength(2);
    expect(listed.resident_profiles[0].profile.full_name).toBe("Test User");
  });
});

describe("changing room", () => {
  it("updates both rooms and moves planned visits, but not past or current ones", async () => {
    const { user, room, residentProfile } = await createResidentWithRoom();
    const target = await createRoom();
    const { visitor } = await createVisitor();
    const base = { residentId: user.id, roomId: room.id };
    const waiting = await createInvitation(base);
    const add = async (status: "authorized" | "checked_in" | "checked_out") => {
      const invitation = await createInvitation({ ...base, visitorId: visitor.id, status: "accepted" });
      return createVisit({ ...base, visitorId: visitor.id, invitationId: invitation.id, status });
    };
    const [planned, inside, done] = [await add("authorized"), await add("checked_in"), await add("checked_out")];

    expect(
      await act({ action: "change_room", residentProfileId: residentProfile.id, newRoomId: target.id })
    ).toBe(200);
    expect((await getRoom(room.id)).isOccupied).toBe(false);
    expect((await getRoom(target.id)).isOccupied).toBe(true);

    const roomOfVisit = new Map((await db.select().from(visits)).map((v) => [v.id, v.roomId]));
    expect([planned, inside, done].map((v) => roomOfVisit.get(v.id))).toEqual([target.id, room.id, room.id]);
    const roomOfInvitation = new Map((await db.select().from(invitations)).map((i) => [i.id, i.roomId]));
    expect(roomOfInvitation.get(waiting.id)).toBe(target.id);
    expect(roomOfInvitation.get(planned.invitationId)).toBe(target.id);
    expect(roomOfInvitation.get(done.invitationId)).toBe(room.id);
  });

  it("lets two residents swap rooms at the same moment", async () => {
    const [a, b] = [await createResidentWithRoom(), await createResidentWithRoom()];
    const statuses = await Promise.all([
      act({ action: "change_room", residentProfileId: a.residentProfile.id, newRoomId: b.room.id }),
      act({ action: "change_room", residentProfileId: b.residentProfile.id, newRoomId: a.room.id }),
    ]);
    expect(statuses).toEqual([200, 200]);
    expect((await getRoom(a.room.id)).residents[0].userId).toBe(b.user.id);
    expect((await getRoom(b.room.id)).residents[0].userId).toBe(a.user.id);
  });

  it("refuses the same room and rooms of another hostel", async () => {
    const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
    const foreign = await createRoom({ hostelId: other.id });
    const { room, residentProfile } = await createResidentWithRoom();
    const move = (newRoomId: string) =>
      act({ action: "change_room", residentProfileId: residentProfile.id, newRoomId });
    expect([await move(room.id), await move(foreign.id)]).toEqual([400, 404]);
  });
});

it("capacity can change, but not below the number living there, nor elsewhere", async () => {
  const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
  const foreign = await createRoom({ hostelId: other.id });
  const room = await createRoom({ capacity: 3 });
  await assign(room.id);
  await assign(room.id);
  const set = (roomId: string, capacity: unknown) =>
    act({ action: "set_room_capacity", roomId, capacity });

  expect(await set(room.id, 1)).toBe(409);
  expect([await set(room.id, 0), await set(room.id, 2.5), await set(room.id, "4")]).toEqual([400, 400, 400]);
  expect(await set(foreign.id, 2)).toBe(404);
  expect(await set(room.id, 2)).toBe(200);
  expect((await getRoom(room.id)).capacity).toBe(2);
  const audits = await db.select().from(auditLogs);
  expect(audits.find((a) => a.action === "room_capacity_changed")?.details).toEqual({
    old_capacity: 3,
    new_capacity: 2,
  });
});
