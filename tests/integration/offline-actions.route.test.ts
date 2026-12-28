// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { POST } from "@/app/api/guard/offline-actions/route";
import { POST as guardCrud } from "@/app/api/guard/crud/route";
import { NextRequest } from "next/server";
import { expireInvitations } from "@/lib/cleanup";
import { db } from "@/lib/db";
import { auditLogs, hostels, invitations, notifications, visitLogs, visits } from "@/lib/db/schema";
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

const HOUR = 60 * 60 * 1000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR);
let guard: { id: string };
let admin: { id: string };
let residentId: string;

/** A visit whose window opened `from` hours ago and closes in `to` hours. */
async function plan(from = 5, to = 5, over: Partial<typeof visits.$inferInsert> = {}) {
  const { user, room } = await createResidentWithRoom();
  residentId = user.id;
  const { visitor } = await createVisitor({ fullName: "Offline Guest" });
  const base = {
    residentId: user.id, roomId: room.id, visitorId: visitor.id, hostelId: over.hostelId ?? TEST_HOSTEL_ID,
  };
  const invitation = await createInvitation({
    ...base, status: "accepted", visitStart: hoursAgo(from), visitEnd: hoursAgo(-to),
  });
  return createVisit({ ...base, invitationId: invitation.id, status: "authorized", ...over });
}
async function send(action: string, visitId: string, ageMs: number) {
  const res = await POST(
    new Request("http://localhost/api", {
      method: "POST",
      body: JSON.stringify({ action, visitId, ageMs }),
    })
  );
  return { status: res.status, ...(await res.json()) };
}
const getVisit = async (id: string) => (await db.select().from(visits).where(eq(visits.id, id)))[0];
const near = (date: Date | null, expected: Date) =>
  expect(Math.abs(date!.getTime() - expected.getTime())).toBeLessThan(5000);

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
  guard = await createUser({ role: "guard" });
  admin = await createUser({ role: "admin" });
  requireUserMock.mockResolvedValue({
    ok: true, userId: guard.id, role: "guard", hostelId: TEST_HOSTEL_ID,
  });
});

it("saves a visit made offline at the times it really happened", async () => {
  const visit = await plan();
  expect((await send("check_in", visit.id, 3 * HOUR)).result).toBe("saved");
  expect((await send("check_out", visit.id, HOUR)).result).toBe("saved");

  const saved = await getVisit(visit.id);
  expect(saved.status).toBe("checked_out");
  near(saved.checkedInAt, hoursAgo(3));
  near(saved.checkedOutAt, hoursAgo(1));

  const logs = await db.select().from(visitLogs).orderBy(visitLogs.createdAt);
  expect(logs.map((l) => [l.action, l.performedBy, l.notes])).toEqual([
    ["checked_in", guard.id, "Recorded offline"],
    ["checked_out", guard.id, "Recorded offline"],
  ]);
  near(logs[0].createdAt, hoursAgo(3));
  const audits = await db.select().from(auditLogs);
  expect(audits.every((a) => a.details?.recorded_offline_at)).toBe(true);
  const told = await db.select().from(notifications).where(eq(notifications.userId, residentId));
  expect(told).toHaveLength(2);
});

describe("the same event reported twice", () => {
  it("counts once, also when both arrive together", async () => {
    const visit = await plan();
    const results = await Promise.all([1, 2, 3].map(() => send("check_in", visit.id, HOUR)));
    expect(results.map((r) => r.result)).toEqual(["saved", "saved", "saved"]);
    expect(await db.select().from(visitLogs)).toHaveLength(1);
    expect(await db.select().from(notifications)).toHaveLength(1);
  });

  it("recognises an online action whose answer got lost, even after the check-out", async () => {
    const visit = await plan();
    const online = (action: string) =>
      guardCrud(
        new NextRequest("http://localhost/api", {
          method: "POST",
          body: JSON.stringify({ action, visitId: visit.id }),
        })
      );
    expect((await online("check_in_visit")).status).toBe(200);
    expect((await online("check_out_visit")).status).toBe(200);
    expect((await send("check_in", visit.id, 6000)).result).toBe("saved");
    expect((await getVisit(visit.id)).status).toBe("checked_out");
    expect(await db.select().from(visitLogs)).toHaveLength(2);
  });
});

it("accepts an entry that was on time, though the visit has expired since", async () => {
  const visit = await plan(10, -2);
  expect(await expireInvitations()).toBe(1);
  expect((await send("check_in", visit.id, 4 * HOUR)).result).toBe("saved");
  expect((await getVisit(visit.id)).status).toBe("checked_in");
  const [invitation] = await db.select().from(invitations);
  expect(invitation.status).toBe("accepted");
});

describe("what cannot be saved", () => {
  async function expectRefused(visitId: string, ageMs: number, reason: RegExp, action = "check_in") {
    const before = await getVisit(visitId);
    const res = await send(action, visitId, ageMs);
    expect(res).toMatchObject({ status: 200, result: "refused", reason: expect.stringMatching(reason) });
    expect(await getVisit(visitId)).toEqual(before);

    const [alert] = await db.select().from(notifications).where(eq(notifications.entityId, visitId));
    expect(alert).toMatchObject({ kind: "alert", userId: admin.id });
    expect(alert.message).toContain(before.visitCode);
    const [audit] = await db.select().from(auditLogs).where(eq(auditLogs.entityId, visitId));
    expect(audit).toMatchObject({ action: "offline_action_refused", userId: guard.id });
  }

  it("a visit cancelled in the meantime", async () => {
    await expectRefused((await plan(5, 5, { status: "cancelled" })).id, HOUR, /cancelled/);
  });
  it("an entry before or after the allowed time", async () => {
    await expectRefused((await plan(2, 5)).id, 4 * HOUR, /not started/);
    await expectRefused((await plan(10, -5)).id, HOUR, /expired/);
  });
  it("someone who had already come in at another time", async () => {
    const visit = await plan(5, 5, { status: "checked_in", checkedInAt: hoursAgo(3) });
    await expectRefused(visit.id, HOUR, /checked_in/);
  });
  it("a check-out from before the check-in", async () => {
    const visit = await plan(5, 5, { status: "checked_in", checkedInAt: hoursAgo(1) });
    await expectRefused(visit.id, 3 * HOUR, /again/, "check_out");
  });
});

it("knows nothing of another hostel's visits", async () => {
  const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
  const visit = await plan(5, 5, { hostelId: other.id });
  expect(await send("check_in", visit.id, HOUR)).toMatchObject({ result: "refused", reason: "Visit not found" });
  expect((await getVisit(visit.id)).status).toBe("authorized");
  expect(await db.select().from(notifications)).toHaveLength(0);
});

it("refuses nonsense and other roles", async () => {
  const { id } = await plan();
  const bad = [
    send("deny", id, 0), send("check_in", "x", 0), send("check_in", id, -1), send("check_in", id, 8 * 24 * HOUR),
  ];
  expect((await Promise.all(bad)).map((r) => r.status)).toEqual([400, 400, 400, 400]);
  requireUserMock.mockResolvedValue({ ok: false, response: Response.json({}, { status: 403 }) });
  expect((await send("check_in", id, 0)).status).toBe(403);
  expect(requireUserMock).toHaveBeenLastCalledWith(["guard", "admin"]);
});
