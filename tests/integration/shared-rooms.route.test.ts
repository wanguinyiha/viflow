// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { POST } from "@/app/api/admin/crud/route";
import { GET } from "@/app/api/admin/data/route";
import { db } from "@/lib/db";
import { hostels, invitations, residentProfiles, rooms, visits } from "@/lib/db/schema";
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

describe("a room is let to one student", () => {
  it("refuses a second one, through every way in", async () => {
    const room = await createRoom();
    expect((await assign(room.id)).status).toBe(201);

    expect((await assign(room.id)).status).toBe(409);
    expect(
      await act({ action: "create_user", email: "b@test.local", password: "secret123", fullName: "New", role: "resident", roomId: room.id })
    ).toBe(409);
    const other = await createResidentWithRoom();
    expect(
      await act({ action: "change_room", residentProfileId: other.residentProfile.id, newRoomId: room.id })
    ).toBe(409);
    expect((await getRoom(room.id)).residents).toHaveLength(1);
  });

  it("gives a free room to one of several simultaneous requests", async () => {
    const room = await createRoom();
    const statuses = await Promise.all([1, 2, 3].map(() => assign(room.id)));
    expect(statuses.map((s) => s.status).sort()).toEqual([201, 409, 409]);
    expect((await getRoom(room.id)).residents).toHaveLength(1);
  });

  it("is guarded by the database itself", async () => {
    const { room } = await createResidentWithRoom();
    const user = await createUser({ role: "resident" });
    await expect(
      db.insert(residentProfiles).values({ userId: user.id, roomId: room.id })
    ).rejects.toThrow();
  });

  it("is free again when the student leaves", async () => {
    const room = await createRoom();
    await assign(room.id);
    const listed = async () =>
      (await (await GET(new Request("http://localhost/api/admin/data?type=rooms"))).json()).rooms[0];
    expect(await listed()).toMatchObject({
      is_occupied: true, resident_profiles: [{ profile: { full_name: "Test User" } }],
    });

    const [resident] = (await getRoom(room.id)).residents;
    expect(await act({ action: "unassign_room", residentProfileId: resident.id })).toBe(200);
    expect(await listed()).toMatchObject({ is_occupied: false, resident_profiles: [] });
    expect((await assign(room.id)).status).toBe(201);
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

  it("two residents moving into each other's rooms wait for neither and change nothing", async () => {
    const [a, b] = [await createResidentWithRoom(), await createResidentWithRoom()];
    const statuses = await Promise.all([
      act({ action: "change_room", residentProfileId: a.residentProfile.id, newRoomId: b.room.id }),
      act({ action: "change_room", residentProfileId: b.residentProfile.id, newRoomId: a.room.id }),
    ]);
    expect(statuses).toEqual([409, 409]);
    expect((await getRoom(a.room.id)).residents[0].userId).toBe(a.user.id);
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
