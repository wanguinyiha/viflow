import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { POST as adminPost } from "@/app/api/admin/crud/route";
import { GET as adminGet } from "@/app/api/admin/data/route";
import { GET as guardGet } from "@/app/api/guard/data/route";
import {
  GET as notificationsGet,
  PATCH as notificationsPatch,
  POST as notificationsPost,
} from "@/app/api/notifications/route";
import { POST as residentPost } from "@/app/api/resident/crud/route";
import { GET as residentGet } from "@/app/api/resident/data/route";
import { db } from "@/lib/db";
import {
  activityReviews,
  hostels,
  notifications,
  profiles,
  residentProfiles,
  rooms,
  vehicles,
  verifications,
  visitLogs,
  visitorProfiles,
} from "@/lib/db/schema";
import {
  createInvitation,
  createNotification,
  createRoom,
  createUser,
  createVisit,
  createVisitor,
  resetDb,
} from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

function signIn(user: { id: string; role: string; hostelId: string | null }) {
  requireUserMock.mockResolvedValue({
    ok: true,
    userId: user.id,
    role: user.role,
    hostelId: user.hostelId,
  });
}

function request(path: string, body?: unknown, method = "POST") {
  return new NextRequest(
    `http://localhost${path}`,
    body === undefined
      ? undefined
      : {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
  );
}

const admin = (body: unknown) => adminPost(request("/api/admin/crud", body));

/** A hostel with one of everything an admin can read or change. */
async function buildHostel(slug: string) {
  const [hostel] = await db.insert(hostels).values({ name: slug, slug }).returning();
  const hostelId = hostel.id;
  const adminUser = await createUser({ role: "admin", hostelId });
  const guard = await createUser({ role: "guard", hostelId });
  const resident = await createUser({ role: "resident", hostelId });
  const room = await createRoom({ hostelId, isOccupied: true });
  const emptyRoom = await createRoom({ hostelId });
  const [residentProfile] = await db
    .insert(residentProfiles)
    .values({ userId: resident.id, roomId: room.id, status: "active" })
    .returning();
  const { visitor } = await createVisitor({ fullName: `Visitor ${slug}` });
  const invitation = await createInvitation({
    residentId: resident.id,
    roomId: room.id,
    visitorId: visitor.id,
    visitorEmail: visitor.email,
    hostelId,
  });
  const visit = await createVisit({
    invitationId: invitation.id,
    visitorId: visitor.id,
    residentId: resident.id,
    roomId: room.id,
    status: "checked_in",
    hostelId,
  });
  const [review] = await db
    .insert(activityReviews)
    .values({ visitId: visit.id, reviewedBy: adminUser.id, action: "flagged", reason: slug })
    .returning();
  await db.insert(visitLogs).values({ visitId: visit.id, action: "check_in" });
  await db.insert(verifications).values({ visitId: visit.id, visitorId: visitor.id });
  await db.insert(vehicles).values({ visitorId: visitor.id, registrationNumber: slug });
  await createNotification({ userId: resident.id });
  return {
    hostelId, adminUser, guard, resident, room, emptyRoom,
    residentProfile, visitor, visit, review,
  };
}

let a: Awaited<ReturnType<typeof buildHostel>>;
let b: Awaited<ReturnType<typeof buildHostel>>;

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
  a = await buildHostel("hostel-a");
  b = await buildHostel("hostel-b");
  signIn(a.adminUser);
});

describe("admin reads", () => {
  it.each([
    ["visitors", "visitors"],
    ["visitor_profiles", "visitor_profiles"],
    ["vehicles", "vehicles"],
    ["activity", "logs"],
    ["activity_reviews", "reviews"],
    ["verifications", "verifications"],
    ["residents", "residents"],
    ["notifications", "notifications"],
  ])("type=%s returns only this hostel's rows", async (type, key) => {
    const res = await adminGet(request(`/api/admin/data?type=${type}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body[key]).toHaveLength(1);
    if (type !== "notifications") expect(body.total).toBe(1);
  });

  it("does not return another hostel's visitor by user id", async () => {
    const res = await adminGet(
      request(`/api/admin/data?type=visitor_profiles&user_id=${b.visitor.userId}`)
    );
    expect((await res.json()).visitor_profiles).toEqual([]);
  });

  it("counts only this hostel in admin and guard stats", async () => {
    const res = await adminGet(request("/api/admin/data?type=stats"));
    expect(await res.json()).toMatchObject({
      totalVisitors: 1,
      totalResidents: 1,
      flaggedActivity: 1,
      pendingVerifications: 1,
    });

    signIn(a.guard);
    const guardRes = await guardGet(request("/api/guard/data?type=stats"));
    expect((await guardRes.json()).flagged_activity).toBe(1);
  });
});

describe("admin writes to another hostel return 404 and change nothing", () => {
  it("room and resident actions", async () => {
    const newcomer = await createUser({ role: "resident", hostelId: a.hostelId });
    const outsider = await createUser({ role: "resident", hostelId: b.hostelId });
    const residentProfileId = b.residentProfile.id;

    const responses = [
      await admin({ action: "delete_room", roomId: b.emptyRoom.id }),
      await admin({ action: "assign_room", roomId: b.emptyRoom.id, userId: newcomer.id }),
      await admin({ action: "assign_room", roomId: a.emptyRoom.id, userId: outsider.id }),
      await admin({ action: "unassign_room", residentProfileId }),
      await admin({ action: "change_room", residentProfileId, newRoomId: a.emptyRoom.id }),
      await admin({
        action: "change_room",
        residentProfileId: a.residentProfile.id,
        newRoomId: b.emptyRoom.id,
      }),
      await admin({ action: "update_resident_status", residentProfileId, status: "inactive" }),
      await admin({
        action: "create_user",
        email: "new@test.local",
        password: "secret123",
        fullName: "New Resident",
        role: "resident",
        roomId: b.emptyRoom.id,
      }),
    ];

    expect(responses.map((r) => r.status)).toEqual(Array(8).fill(404));
    expect(await db.select().from(rooms)).toHaveLength(4);
    const residents = await db.select().from(residentProfiles);
    expect(residents).toHaveLength(2);
    expect(residents).toContainEqual(b.residentProfile);
    expect(
      await db.select().from(profiles).where(eq(profiles.email, "new@test.local"))
    ).toHaveLength(0);
  });

  it("visitor checks, for admins and guards", async () => {
    for (const user of [a.adminUser, a.guard]) {
      signIn(user);
      for (const action of ["verify_visitor_id", "verify_visitor_photo"]) {
        const res = await admin({ action, visitorProfileId: b.visitor.id });
        expect(res.status).toBe(404);
      }
    }
    const [row] = await db
      .select()
      .from(visitorProfiles)
      .where(eq(visitorProfiles.id, b.visitor.id));
    expect(row).toMatchObject({ idVerified: false, photoVerified: false });
  });

  it("activity reviews", async () => {
    const responses = [
      await admin({ action: "flag_activity", visitId: b.visit.id, reason: "x" }),
      await admin({ action: "resolve_activity", reviewId: b.review.id }),
      await admin({ action: "escalate_activity", reviewId: b.review.id }),
    ];
    expect(responses.map((r) => r.status)).toEqual([404, 404, 404]);
    expect(await db.select().from(activityReviews)).toHaveLength(2);
    const [row] = await db
      .select()
      .from(activityReviews)
      .where(eq(activityReviews.id, b.review.id));
    expect(row.action).toBe("flagged");
  });
});

describe("the same actions still work inside the hostel", () => {
  it("moves, updates and unassigns a resident, then deletes the room", async () => {
    const residentProfileId = a.residentProfile.id;
    const responses = [
      await admin({ action: "change_room", residentProfileId, newRoomId: a.emptyRoom.id }),
      await admin({ action: "update_resident_status", residentProfileId, status: "inactive" }),
      await admin({ action: "unassign_room", residentProfileId }),
      await admin({ action: "delete_room", roomId: a.emptyRoom.id }),
      await admin({ action: "verify_visitor_id", visitorProfileId: a.visitor.id }),
      await admin({ action: "resolve_activity", reviewId: a.review.id }),
    ];
    expect(responses.map((r) => r.status)).toEqual(Array(6).fill(200));
  });

  it("assigns a room to a resident of the hostel", async () => {
    const user = await createUser({ role: "resident", hostelId: a.hostelId });
    const res = await admin({
      action: "assign_room",
      roomId: a.emptyRoom.id,
      userId: user.id,
    });
    expect(res.status).toBe(201);
  });

  it("records the signed-in admin as reviewer and alerts only this hostel", async () => {
    const res = await admin({
      action: "flag_activity",
      visitId: a.visit.id,
      reason: "Loud",
      reviewedBy: b.adminUser.id,
    });
    expect(res.status).toBe(201);
    const [review] = await db
      .select()
      .from(activityReviews)
      .where(eq(activityReviews.reason, "Loud"));
    expect(review.reviewedBy).toBe(a.adminUser.id);

    const count = async (userId: string) =>
      (await db.select().from(notifications).where(eq(notifications.userId, userId))).length;
    expect(await count(a.adminUser.id)).toBe(1);
    expect(await count(b.adminUser.id)).toBe(0);
  });
});

describe("notifications", () => {
  it("staff cannot read, send or mark another hostel's notifications", async () => {
    const userId = b.resident.id;
    const url = "/api/notifications";
    const responses = [
      await notificationsGet(request(`${url}?userId=${userId}`)),
      await notificationsPost(request(url, { userId, title: "T", message: "M" })),
      await notificationsPatch(request(url, { userId }, "PATCH")),
    ];
    expect(responses.map((r) => r.status)).toEqual([403, 403, 403]);

    const own = await notificationsGet(request(`${url}?userId=${a.resident.id}`));
    expect(own.status).toBe(200);
  });
});

describe("resident visitor search", () => {
  it("finds only visitors the resident has invited or hosted", async () => {
    signIn(a.resident);
    const res = await residentGet(
      request("/api/resident/data?type=search_visitors&q=Visitor")
    );
    const { data } = await res.json();
    expect(data.map((v: { id: string }) => v.id)).toEqual([a.visitor.id]);
  });

  it("cannot save a stranger as a favourite to read their details", async () => {
    signIn(a.resident);
    const save = (visitorId: string) =>
      residentPost(request("/api/resident/crud", { action: "add_favourite", visitorId }));
    expect((await save(b.visitor.id)).status).toBe(404);
    expect((await save(a.visitor.id)).status).toBe(201);
  });
});
