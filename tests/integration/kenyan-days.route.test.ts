// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET as adminData } from "@/app/api/admin/data/route";
import { POST as residentCrud } from "@/app/api/resident/crud/route";
import { db } from "@/lib/db";
import { invitations } from "@/lib/db/schema";
import { startOfHostelDay } from "@/lib/hostel-time";
import {
  createInvitation,
  createResidentWithRoom,
  createVisit,
  createVisitor,
  resetDb,
  TEST_HOSTEL_ID,
} from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

const signIn = (userId: string, role: string) =>
  requireUserMock.mockResolvedValue({ ok: true, userId, role, hostelId: TEST_HOSTEL_ID });

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
});

it("an invitation for a date starts at midnight in Kenya", async () => {
  const { user, room } = await createResidentWithRoom();
  signIn(user.id, "resident");
  const res = await residentCrud(
    new NextRequest("http://localhost/api", {
      method: "POST",
      body: JSON.stringify({
        action: "create_invitation",
        visitorEmail: "friend@test.local",
        roomId: room.id,
        visitStart: "2030-12-25",
      }),
    })
  );
  expect(res.status).toBe(201);
  const [row] = await db.select().from(invitations);
  expect(row.visitStart.toISOString()).toBe("2030-12-24T21:00:00.000Z");
});

it("statistics count a check-in on the Kenyan day and hour it happened", async () => {
  const { user, room } = await createResidentWithRoom();
  const { visitor } = await createVisitor();
  // 00:30 today and 23:30 yesterday in Kenya: one UTC day, two Kenyan days.
  const midnight = startOfHostelDay().getTime();
  for (const minutes of [30, -30]) {
    const at = new Date(midnight + minutes * 60_000);
    const base = { residentId: user.id, roomId: room.id, visitorId: visitor.id, createdAt: at };
    const invitation = await createInvitation({ ...base, status: "accepted" });
    await createVisit({ ...base, invitationId: invitation.id, status: "checked_out", checkedInAt: at });
  }
  signIn(user.id, "admin");

  const get = async (query: string) =>
    (await adminData(new Request(`http://localhost/api/admin/data?${query}`))).json();
  const analytics = await get("type=analytics&days=7");
  expect(analytics.series).toHaveLength(7);
  expect(analytics.series.slice(-2).map((d: { checkIns: number }) => d.checkIns)).toEqual([1, 1]);
  expect(analytics.totals).toEqual({ visits: 2, invitations: 2, checkIns: 2 });
  expect([analytics.hourly[0].count, analytics.hourly[23].count]).toEqual([1, 1]);
  expect((await get("type=stats")).todaysVisits).toBe(1);
});
