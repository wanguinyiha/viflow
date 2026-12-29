// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/resident/data/route";
import type { visits } from "@/lib/db/schema";
import {
  createInvitation, createResidentWithRoom, createUser, createVisit, createVisitor, resetDb,
} from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);
beforeEach(resetDb);

const live = async (userId: string) => {
  requireUserMock.mockResolvedValue({ ok: true, userId, role: "resident" });
  const res = await GET(new NextRequest("http://localhost/api/resident/data?type=live"));
  return (await res.json()).data as { name: string; status: string }[];
};

it("shows a resident who is inside, on the way and gone today, and nobody else", async () => {
  const { user, room } = await createResidentWithRoom();
  const home = { residentId: user.id, roomId: room.id };
  type Extra = Partial<typeof visits.$inferInsert>;
  const guest = async (fullName: string, start: number, visit: Extra | null, status = "accepted") => {
    const { visitor } = await createVisitor({ fullName });
    const invitation = await createInvitation({
      ...home, visitorName: fullName, visitStart: inDays(start),
      status: status as "accepted" | "pending" | "cancelled",
    });
    if (visit) {
      await createVisit({ ...home, visitorId: visitor.id, invitationId: invitation.id, ...visit });
    }
  };
  await guest("Next week", 7, { status: "authorized" });
  await guest("Not registered", 1, null, "pending");
  await guest("Inside too long", -3, { status: "checked_in", checkedInAt: inDays(-3) });
  await guest("Just left", 0, { status: "checked_out", checkedOutAt: new Date() });
  await guest("Left last week", -7, { status: "checked_out", checkedOutAt: inDays(-7) });
  await guest("Never came", -3, { status: "authorized" });
  await guest("Never registered", -3, null, "pending");
  await guest("Cancelled", 1, null, "cancelled");
  await guest("Turned away", 0, { status: "denied" });

  expect((await live(user.id)).map((v) => [v.name, v.status])).toEqual([
    ["Inside too long", "checked_in"],
    ["Not registered", "invited"],
    ["Next week", "authorized"],
    ["Just left", "checked_out"],
  ]);
  expect(await live((await createUser({ role: "resident" })).id)).toEqual([]);
});
