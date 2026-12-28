// @vitest-environment node
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { GET as listRequests, POST as decide } from "@/app/api/admin/residency-requests/route";
import { POST as askToJoin } from "@/app/api/resident/residency-request/route";
import { db } from "@/lib/db";
import {
  auditLogs,
  hostels,
  notifications,
  profiles,
  residencyRequests,
  residentProfiles,
  rooms,
} from "@/lib/db/schema";
import { getResidencyState } from "@/lib/residency";
import { createResidentWithRoom, createRoom, createUser, resetDb, TEST_HOSTEL_ID } from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

type User = Awaited<ReturnType<typeof createUser>>;

function signIn(user: User) {
  requireUserMock.mockResolvedValue({
    ok: true,
    userId: user.id,
    role: user.role,
    fullName: user.fullName,
    email: user.email,
    hostelId: user.hostelId,
  });
}

function post(body: unknown) {
  return new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function join(user: User, body: Record<string, unknown> = {}) {
  signIn(user);
  return askToJoin(post({ hostelId: TEST_HOSTEL_ID, roomNote: "A-04", ...body }));
}

const newcomer = () => createUser({ role: "resident", hostelId: null, fullName: "New Comer" });

async function pendingRequest() {
  const user = await newcomer();
  const [request] = await db
    .insert(residencyRequests)
    .values({ userId: user.id, hostelId: TEST_HOSTEL_ID, roomNote: "A-04", studentNumber: "S-1" })
    .returning();
  return { user, request };
}

async function getProfile(id: string) {
  const [row] = await db.select().from(profiles).where(eq(profiles.id, id));
  return row;
}

let admin: User;
beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
  admin = await createUser({ role: "admin" });
});

describe("asking to join a hostel", () => {
  it("creates a waiting request and tells that hostel's active admins only", async () => {
    const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
    await createUser({ role: "admin", hostelId: other.id });
    await createUser({ role: "admin", deactivatedAt: new Date() });
    const user = await newcomer();

    expect((await join(user)).status).toBe(201);
    expect(await getResidencyState(user.id)).toEqual({
      state: "pending",
      hostelName: "Test Hostel",
      roomNote: "A-04",
    });
    // Not part of the hostel yet, so nothing of it can be read.
    expect((await getProfile(user.id)).hostelId).toBeNull();
    const sent = await db.select().from(notifications);
    expect(sent.map((n) => n.userId)).toEqual([admin.id]);
  });

  it("keeps one waiting request per person, even when sent twice at once", async () => {
    const user = await newcomer();
    const results = await Promise.all([join(user), join(user)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.select().from(residencyRequests)).toHaveLength(1);
  });

  it("refuses unknown and suspended hostels, and missing details", async () => {
    const [closed] = await db
      .insert(hostels)
      .values({ name: "Closed", slug: "closed", status: "suspended" })
      .returning();
    const user = await newcomer();
    const results = [
      await join(user, { hostelId: randomUUID() }),
      await join(user, { hostelId: closed.id }),
      await join(user, { roomNote: "  " }),
    ];
    expect(results.map((r) => r.status)).toEqual([400, 400, 400]);
  });

  it("refuses a resident who has a room, and moving to another hostel alone", async () => {
    const { user } = await createResidentWithRoom();
    expect((await join(user)).status).toBe(409);

    const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
    const roomless = await createUser({ role: "resident" });
    expect((await join(roomless, { hostelId: other.id })).status).toBe(400);
  });
});

describe("deciding on a request", () => {
  it("approval joins the hostel, takes the room, and is audited", async () => {
    const { user, request } = await pendingRequest();
    const room = await createRoom();
    signIn(admin);

    const listed = await (await listRequests()).json();
    expect(listed.requests).toMatchObject([{ id: request.id, full_name: "New Comer", room_note: "A-04" }]);

    const res = await decide(post({ decision: "approve", requestId: request.id, roomId: room.id }));
    expect(res.status).toBe(200);
    expect((await getProfile(user.id)).hostelId).toBe(TEST_HOSTEL_ID);
    expect(await getResidencyState(user.id)).toEqual({ state: "active" });
    const [home] = await db.select().from(residentProfiles);
    expect(home).toMatchObject({ userId: user.id, roomId: room.id, studentNumber: "S-1" });
    expect((await db.select().from(rooms))[0].isOccupied).toBe(true);
    expect((await db.select().from(auditLogs))[0]).toMatchObject({
      action: "residency_approved",
      userId: admin.id,
      hostelId: TEST_HOSTEL_ID,
    });
    expect((await db.select().from(notifications))[0].userId).toBe(user.id);
    expect((await (await listRequests()).json()).requests).toEqual([]);
  });

  it("rejection leaves them outside with the reason, and they may ask again", async () => {
    const { user, request } = await pendingRequest();
    signIn(admin);
    const res = await decide(post({ decision: "reject", requestId: request.id, note: "Unknown name" }));
    expect(res.status).toBe(200);
    expect((await getProfile(user.id)).hostelId).toBeNull();
    expect(await getResidencyState(user.id)).toEqual({
      state: "none",
      rejection: { hostelName: "Test Hostel", note: "Unknown name" },
    });
    expect((await join(user)).status).toBe(201);
  });

  it("another hostel's admin can neither see nor decide it, nor give away its rooms", async () => {
    const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
    const outsider = await createUser({ role: "admin", hostelId: other.id });
    const { request } = await pendingRequest();
    const foreignRoom = await createRoom({ hostelId: other.id });

    signIn(outsider);
    expect((await (await listRequests()).json()).requests).toEqual([]);
    const byOutsider = await decide(
      post({ decision: "approve", requestId: request.id, roomId: foreignRoom.id })
    );
    signIn(admin);
    const intoForeignRoom = await decide(
      post({ decision: "approve", requestId: request.id, roomId: foreignRoom.id })
    );
    expect([byOutsider.status, intoForeignRoom.status]).toEqual([404, 404]);
    expect(await db.select().from(residentProfiles)).toHaveLength(0);
  });

  it("two admins approving into the last place of a room cannot both succeed", async () => {
    const first = await pendingRequest();
    const second = await pendingRequest();
    const room = await createRoom({ capacity: 1 });
    signIn(admin);
    const results = await Promise.all(
      [first, second].map(({ request }) =>
        decide(post({ decision: "approve", requestId: request.id, roomId: room.id }))
      )
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await db.select().from(residentProfiles)).toHaveLength(1);
  });

  it("a request is decided once, and never for a deactivated account", async () => {
    const { request } = await pendingRequest();
    const room = await createRoom();
    signIn(admin);
    await decide(post({ decision: "reject", requestId: request.id }));
    const again = await decide(post({ decision: "approve", requestId: request.id, roomId: room.id }));

    const gone = await pendingRequest();
    await db.update(profiles).set({ deactivatedAt: new Date() }).where(eq(profiles.id, gone.user.id));
    const late = await decide(
      post({ decision: "approve", requestId: gone.request.id, roomId: room.id })
    );
    expect([again.status, late.status]).toEqual([409, 409]);
    expect(await db.select().from(residentProfiles)).toHaveLength(0);
  });
});
