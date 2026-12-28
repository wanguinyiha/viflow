// @vitest-environment node
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { GET as adminList } from "@/app/api/admin/deliveries/route";
import { GET as rollCall } from "@/app/api/admin/roll-call/route";
import { GET, POST } from "@/app/api/guard/deliveries/route";
import { deleteOldDeliveries } from "@/lib/cleanup";
import { alertLateDeliveries } from "@/lib/curfew-alerts";
import { db } from "@/lib/db";
import {
  auditLogs,
  deliveries,
  hostels,
  notifications,
  profiles,
  residentProfiles,
  watchlistEntries,
} from "@/lib/db/schema";
import { createResidentWithRoom, createUser, resetDb, TEST_HOSTEL_ID } from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

const URL_ = "http://localhost/api";
const MINUTE = 60 * 1000;
let guard: { id: string };
let admin: { id: string };
let resident: { id: string; roomNumber: string };

function as(user: { id: string }, role: string, hostelId: string | null = TEST_HOSTEL_ID) {
  requireUserMock.mockImplementation(async (roles: string[]) =>
    roles.includes(role)
      ? { ok: true, userId: user.id, role, hostelId }
      : { ok: false, response: new Response(null, { status: 403 }) }
  );
}
async function post(body: unknown) {
  const res = await POST(new Request(URL_, { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
}
const letIn = (over = {}) =>
  post({
    action: "let_in", id: randomUUID(), residentId: resident.id,
    courierName: "Brian Rider", company: "Glovo", phone: "0712345678", plate: "", minutes: 15, ...over,
  });
const get = async (query = "") => (await GET(new NextRequest(`${URL_}${query}`))).json();
const saved = () => db.select().from(deliveries);
const otherHostel = async () =>
  (await db.insert(hostels).values({ name: "Other", slug: "other" }).returning())[0].id;

beforeEach(async () => {
  await resetDb();
  guard = await createUser({ role: "guard" });
  admin = await createUser({ role: "admin" });
  const { user, room } = await createResidentWithRoom();
  await db.update(profiles).set({ phone: "0799999999" }).where(eq(profiles.id, user.id));
  resident = { id: user.id, roomNumber: room.roomNumber };
  as(guard, "guard");
});

describe("letting a courier in", () => {
  it("records it, tells the resident and shows it until they leave", async () => {
    expect((await letIn()).status).toBe(201);
    const [delivery] = await saved();
    expect(delivery).toMatchObject({
      hostelId: TEST_HOSTEL_ID, courierName: "Brian Rider", plate: null, recordedBy: guard.id, leftAt: null,
    });
    expect(delivery.leaveBy.getTime() - delivery.enteredAt.getTime()).toBe(15 * MINUTE);

    const [told, ...others] = await db.select().from(notifications);
    expect(others).toEqual([]);
    expect(told).toMatchObject({ userId: resident.id, title: "Your delivery is here" });
    expect(told.message).toContain("Brian Rider (Glovo)");

    const inside = await get();
    expect(inside.deliveries).toMatchObject([{ id: delivery.id, name: "Brian Rider", host_name: "Res Test" }]);
    expect(JSON.stringify(inside)).not.toContain("0799999999");

    expect((await post({ action: "left", id: delivery.id })).status).toBe(200);
    expect((await post({ action: "left", id: delivery.id })).status).toBe(404);
    expect((await get()).deliveries).toEqual([]);
    const logs = await db.select().from(auditLogs).orderBy(auditLogs.createdAt);
    expect(logs.map((l) => l.action)).toEqual(["delivery_let_in", "delivery_left"]);
    // The courier's details must be gone once the delivery is deleted.
    expect(JSON.stringify(logs)).not.toContain("Brian");
  });

  it("records a form that is sent twice once", async () => {
    const id = randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => letIn({ id })));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(await saved()).toHaveLength(1);
    expect(await db.select().from(notifications)).toHaveLength(1);
    expect(await db.select().from(auditLogs)).toHaveLength(1);
  });

  it.each([{ courierName: " " }, { minutes: 600 }, { minutes: "15" }, { residentId: "x" }, { id: undefined }])(
    "refuses %o",
    async (over) => {
      expect((await letIn(over)).status).toBe(400);
      expect(await saved()).toEqual([]);
    }
  );

  it("only goes to people who live in this hostel now", async () => {
    expect((await letIn({ residentId: guard.id })).status).toBe(404);
    as(guard, "guard", await otherHostel());
    expect((await letIn()).status).toBe(404);
    as(guard, "guard", null);
    expect((await letIn()).status).toBe(404);

    as(guard, "guard");
    await db.update(residentProfiles).set({ status: "inactive" });
    expect((await letIn()).status).toBe(404);
    expect(await saved()).toEqual([]);
  });
});

it("another hostel can neither see nor close a delivery", async () => {
  await letIn();
  const [{ id }] = await saved();
  const other = await otherHostel();
  as(guard, "guard", other);
  expect((await get()).deliveries).toEqual([]);
  expect((await post({ action: "left", id })).status).toBe(404);
  as(admin, "admin", other);
  expect((await (await adminList()).json()).deliveries).toEqual([]);
});

describe("finding the resident", () => {
  const find = async (query: string) =>
    (await get(`?resident=${encodeURIComponent(query)}`)).residents.map((r: { id: string }) => r.id);

  it("works by name or room, without personal details", async () => {
    expect(await find("res t")).toEqual([resident.id]);
    expect(await find(resident.roomNumber.toLowerCase())).toEqual([resident.id]);
    expect(await find(`a-${resident.roomNumber}`)).toEqual([resident.id]);
    const { residents } = await get("?resident=res");
    expect(Object.keys(residents[0]).sort()).toEqual(["block", "id", "name", "room_number"]);
  });

  it("does not hand out the list, nor people elsewhere", async () => {
    for (const query of ["", "r", "%%", "__"]) expect(await find(query)).toEqual([]);
    as(guard, "guard", await otherHostel());
    expect(await find("res")).toEqual([]);
  });
});

it("stops a courier who may be on the watchlist until the guard has checked", async () => {
  await db.insert(watchlistEntries).values({
    hostelId: TEST_HOSTEL_ID, fullName: "Someone Else", phone: "+254712345678", reason: "Theft",
  });
  const refused = await letIn();
  expect(refused.status).toBe(409);
  expect(refused.watchlist).toMatchObject({ level: "possible", by: ["phone number"] });
  expect(JSON.stringify(refused)).not.toContain("Theft");
  expect(await saved()).toEqual([]);

  expect((await letIn({ confirmedDifferent: true })).status).toBe(201);
  const logs = await db.select().from(auditLogs);
  expect(logs.map((l) => l.action).sort()).toEqual(["delivery_let_in", "watchlist_different_person"]);
});

describe("for admins", () => {
  it("couriers inside are on the roll call and its file", async () => {
    await letIn();
    as(admin, "admin");
    const body = await (await rollCall(new NextRequest(URL_))).json();
    expect(body.deliveries).toMatchObject([{ name: "Brian Rider", host_phone: "0799999999" }]);
    const csv = await (await rollCall(new NextRequest(`${URL_}?format=csv`))).text();
    expect(csv).toContain(",Delivery,Brian Rider,0712 345 678,Block A,");
  });

  it("the history is theirs only", async () => {
    await letIn();
    expect((await adminList()).status).toBe(403);
    as(admin, "admin");
    expect((await (await adminList()).json()).deliveries).toMatchObject([
      { courier_name: "Brian Rider", company: "Glovo", resident_name: "Res Test", left_at: null },
    ]);
  });
});

it("a late courier is reported once, to the admins, guards and resident", async () => {
  await letIn();
  const [{ leaveBy }] = await saved();
  await db.delete(notifications);
  expect(await alertLateDeliveries(new Date(leaveBy.getTime() - 1))).toBe(0);
  const counts = await Promise.all([1, 2, 3].map(() => alertLateDeliveries(leaveBy)));
  expect(counts.sort()).toEqual([0, 0, 1]);

  const messages = await db.select().from(notifications);
  expect(messages.map((m) => m.userId).sort()).toEqual([admin.id, guard.id, resident.id].sort());
  expect(messages.find((m) => m.userId === guard.id)).toMatchObject({
    title: "1 delivery should have left", message: "Still inside: Brian Rider.",
    link: "/dashboard/guard/deliveries",
  });

  await letIn();
  await db.update(deliveries).set({ leftAt: new Date() });
  expect(await alertLateDeliveries(new Date(leaveBy.getTime() + 60 * MINUTE))).toBe(0);
});

it("details are deleted 90 days after the courier left, never while inside", async () => {
  const days = (n: number) => new Date(Date.now() - n * 24 * 60 * MINUTE);
  for (const [name, leftAt] of [["Old", days(91)], ["Recent", days(89)], ["Inside", null]] as const) {
    const id = randomUUID();
    await letIn({ id, courierName: name });
    await db.update(deliveries).set({ enteredAt: days(100), leftAt }).where(eq(deliveries.id, id));
  }
  expect(await deleteOldDeliveries()).toBe(1);
  expect((await saved()).map((d) => d.courierName).sort()).toEqual(["Inside", "Recent"]);
});
