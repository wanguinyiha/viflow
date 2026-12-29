// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/admin/inside/route";
import { db } from "@/lib/db";
import { deliveries, hostels } from "@/lib/db/schema";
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

const as = (hostelId: string) =>
  requireUserMock.mockResolvedValue({ ok: true, userId: "x", role: "admin", hostelId });

beforeEach(resetDb);

it("lists visitors and couriers inside, without phone numbers or residents", async () => {
  const { user, room } = await createResidentWithRoom();
  const base = { residentId: user.id, roomId: room.id };
  const { visitor } = await createVisitor({ fullName: "Asha Inside" });
  for (const status of ["checked_in", "checked_out", "authorized"] as const) {
    const invitation = await createInvitation({ ...base, visitorId: visitor.id, status: "accepted" });
    await createVisit({
      ...base, visitorId: visitor.id, invitationId: invitation.id, status,
      checkedInAt: new Date(Date.now() - 60_000),
    });
  }
  const courier = {
    ...base, hostelId: TEST_HOSTEL_ID, courierName: "Brian Rider", phone: "0712345678",
    leaveBy: new Date(Date.now() + 60_000),
  };
  await db.insert(deliveries).values([courier, { ...courier, courierName: "Gone", leftAt: new Date() }]);

  as(TEST_HOSTEL_ID);
  const { people } = await (await GET()).json();
  expect(people.map((p: { name: string }) => p.name)).toEqual(["Brian Rider", "Asha Inside"]);
  expect(Object.keys(people[0]).sort()).toEqual(["block", "host_name", "id", "name", "room_number", "since"]);

  const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
  as(other.id);
  expect((await (await GET()).json()).people).toEqual([]);
});

it("is for admins only", async () => {
  requireUserMock.mockResolvedValue({ ok: false, response: Response.json({}, { status: 403 }) });
  expect((await GET()).status).toBe(403);
  expect(requireUserMock).toHaveBeenCalledWith(["admin"]);
});
