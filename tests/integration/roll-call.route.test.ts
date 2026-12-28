// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { GET } from "@/app/api/admin/roll-call/route";
import { GET as guardData } from "@/app/api/guard/data/route";
import { alertLateVisitors } from "@/lib/curfew-alerts";
import { db } from "@/lib/db";
import { auditLogs, hostels, notifications, visits } from "@/lib/db/schema";
import {
  createInvitation,
  createResidentWithRoom,
  createUser,
  createVisit,
  createVisitor,
  resetDb,
  TEST_HOSTEL_ID,
} from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

const kenya = (time: string) => new Date(`${time}:00+03:00`);
let admin: { id: string };
let guard: { id: string };

function as(role: string, hostelId: string | null = TEST_HOSTEL_ID) {
  requireUserMock.mockImplementation(async (roles: string[]) =>
    roles.includes(role)
      ? { ok: true, userId: role === "admin" ? admin.id : guard.id, role, hostelId }
      : { ok: false, response: new Response(null, { status: 403 }) }
  );
}
const get = (query = "") => GET(new NextRequest(`http://localhost/api${query}`));

async function comeIn(fullName: string, at: Date, over: Partial<typeof visits.$inferInsert> = {}) {
  const { user, room } = await createResidentWithRoom();
  const { visitor } = await createVisitor({ fullName, phone: "+254712345678" });
  const base = {
    residentId: user.id, roomId: room.id, visitorId: visitor.id,
    hostelId: over.hostelId ?? TEST_HOSTEL_ID,
  };
  const invitation = await createInvitation({ ...base, status: "accepted", visitStart: at });
  const visit = await createVisit({
    ...base, invitationId: invitation.id, status: "checked_in", checkedInAt: at, ...over,
  });
  return { visit, resident: user };
}
const setCurfew = (curfewEnd: string | null) =>
  db.update(hostels).set({ curfewEnd }).where(eq(hostels.id, TEST_HOSTEL_ID));
const otherHostel = async () =>
  (await db.insert(hostels).values({ name: "Other", slug: "other" }).returning())[0].id;

beforeEach(async () => {
  await resetDb();
  admin = await createUser({ role: "admin" });
  guard = await createUser({ role: "guard" });
  as("admin");
});

describe("roll call", () => {
  it("shows only the visitors who are inside this hostel", async () => {
    await comeIn("Asha", kenya("2030-05-01T14:00"));
    await comeIn("Gone", kenya("2030-05-01T14:00"), { status: "checked_out" });
    await comeIn("Elsewhere", kenya("2030-05-01T14:00"), { hostelId: await otherHostel() });
    await setCurfew("21:00");

    const body = await (await get()).json();
    expect(body.visitors).toHaveLength(1);
    expect(body.visitors[0]).toMatchObject({
      name: "Asha", host_name: "Res Test", leave_by: kenya("2030-05-01T21:00").toISOString(),
    });
    expect(body.resident_count).toBe(3);
    // Looking is not recorded, downloading is.
    expect(await db.select().from(auditLogs)).toEqual([]);
  });

  it("downloads visitors and residents, and records it", async () => {
    await comeIn("=HYPERLINK(1)", kenya("2030-05-01T14:00"));
    const res = await get("?format=csv");
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toMatch(/roll-call-\d{4}-\d\d-\d\d\.csv/);
    const lines = (await res.text()).split("\r\n");
    expect(lines[4]).toMatch(
      /^,Visitor,'=HYPERLINK\(1\),0712 345 678,Block A,Room T-\w+,Res Test,,"1 May 2030, 14:00"$/
    );
    expect(lines[5]).toMatch(/^,Resident,Res Test,,Block A,Room T-\w+,,,$/);
    expect(await db.select().from(auditLogs)).toMatchObject([
      { action: "roll_call_downloaded", userId: admin.id, details: { visitors: 1, deliveries: 0, residents: 1 } },
    ]);
  });

  it("is closed to guards, and empty for an admin without a hostel", async () => {
    await comeIn("Asha", new Date());
    as("guard");
    expect((await get()).status).toBe(403);
    expect((await get("?format=csv")).status).toBe(403);
    as("admin", null);
    expect(await (await get()).json()).toEqual({ visitors: [], deliveries: [], resident_count: 0 });
  });
});

it("tells guards when each visitor must leave", async () => {
  await comeIn("Asha", kenya("2030-05-01T14:00"));
  await setCurfew("21:00");
  as("guard");
  const res = await guardData(new NextRequest("http://localhost/api?type=active"));
  const { data } = await res.json();
  expect(data).toMatchObject([{ leave_by: kenya("2030-05-01T21:00").toISOString() }]);
});

describe("late visitors", () => {
  const sent = () => db.select().from(notifications);

  it("are reported once, to the admins, guards and host", async () => {
    await setCurfew("21:00");
    const { resident } = await comeIn("Asha", kenya("2030-05-01T14:00"));
    await createUser({ role: "guard", deactivatedAt: new Date() });

    expect(await alertLateVisitors(kenya("2030-05-01T20:59"))).toBe(0);
    expect(await sent()).toEqual([]);

    const now = kenya("2030-05-01T21:00");
    const counts = await Promise.all([1, 2, 3].map(() => alertLateVisitors(now)));
    expect(counts.sort()).toEqual([0, 0, 1]);
    expect(await alertLateVisitors(kenya("2030-05-02T21:30"))).toBe(0);

    const messages = await sent();
    expect(messages.map((m) => m.userId).sort()).toEqual([admin.id, guard.id, resident.id].sort());
    expect(messages.find((m) => m.userId === admin.id)).toMatchObject({
      title: "1 visitor should have left", message: "Still inside: Asha.",
      kind: "alert", link: "/dashboard/admin/roll-call",
    });
    expect(messages.find((m) => m.userId === resident.id)?.message).toContain("1 May 2030, 21:00");
  });

  it("come together in one message per hostel, by its own curfew", async () => {
    await setCurfew("21:00");
    const other = await otherHostel();
    const otherAdmin = await createUser({ role: "admin", hostelId: other });
    const at = kenya("2030-05-01T14:00");
    for (const name of ["A", "B", "C", "D", "E", "F", "G"]) await comeIn(name, at);
    await comeIn("Theirs", at, { hostelId: other });

    // The other hostel has no curfew: there the visit lasts a day.
    expect(await alertLateVisitors(kenya("2030-05-01T22:00"))).toBe(7);
    const toAdmin = (await sent()).filter((m) => m.userId === admin.id);
    expect(toAdmin.map((m) => [m.title, m.message])).toEqual([
      ["7 visitors should have left", "Still inside: A, B, C, D, E and 2 more."],
    ]);
    expect((await sent()).some((m) => m.userId === otherAdmin.id)).toBe(false);
    expect(await alertLateVisitors(kenya("2030-05-02T14:00"))).toBe(1);
    expect((await sent()).some((m) => m.userId === otherAdmin.id)).toBe(true);
  });

  it("says nothing about someone who has left", async () => {
    await setCurfew("21:00");
    await comeIn("Asha", kenya("2030-05-01T14:00"), { status: "checked_out" });
    expect(await alertLateVisitors(kenya("2030-05-01T22:00"))).toBe(0);
  });

  it("tries again when the messages could not be saved", async () => {
    await comeIn("Asha", kenya("2030-05-01T14:00"));
    const now = kenya("2030-05-03T00:00");
    const original = db.transaction.bind(db);
    const spy = vi.spyOn(db, "transaction").mockImplementationOnce((run) =>
      original(async (tx) => {
        await run(tx);
        throw new Error("connection lost");
      })
    );
    await expect(alertLateVisitors(now)).rejects.toThrow("connection lost");
    spy.mockRestore();
    expect(await sent()).toEqual([]);
    expect(await alertLateVisitors(now)).toBe(1);
  });
});
