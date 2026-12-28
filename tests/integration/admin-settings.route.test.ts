// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { GET, PATCH } from "@/app/api/admin/settings/route";
import { db } from "@/lib/db";
import { auditLogs, hostels } from "@/lib/db/schema";
import { createUser, resetDb, TEST_HOSTEL_ID } from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

const patch = async (body: unknown) =>
  (
    await PATCH(
      new Request("http://localhost/api", { method: "PATCH", body: JSON.stringify(body) })
    )
  ).status;
const change = (idPhotoDays: unknown) => patch({ idPhotoDays });

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
  const admin = await createUser({ role: "admin" });
  requireUserMock.mockResolvedValue({
    ok: true, userId: admin.id, role: "admin", hostelId: TEST_HOSTEL_ID,
  });
});

it("an admin changes the photo period of their own hostel only", async () => {
  const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
  expect(await (await GET()).json()).toEqual({ id_photo_days: 90, curfew: null });
  expect(await change(30)).toBe(200);
  expect(await (await GET()).json()).toEqual({ id_photo_days: 30, curfew: null });

  const [untouched] = await db.select().from(hostels).where(eq(hostels.id, other.id));
  expect(untouched.idPhotoDays).toBe(90);
  const [audit] = await db.select().from(auditLogs);
  expect(audit).toMatchObject({
    action: "id_photo_days_changed",
    hostelId: TEST_HOSTEL_ID,
    details: { old_days: 90, new_days: 30 },
  });
});

it.each([0, 366, 2.5, "30", null])("refuses %j days", async (days) => {
  expect(await change(days)).toBe(400);
});

it("an admin sets and switches off the curfew, without touching the photo period", async () => {
  expect(await patch({ curfew: "21:30" })).toBe(200);
  expect(await (await GET()).json()).toEqual({ id_photo_days: 90, curfew: "21:30" });
  expect(await patch({ curfew: null })).toBe(200);
  expect(await (await GET()).json()).toEqual({ id_photo_days: 90, curfew: null });
  const audits = await db.select().from(auditLogs).orderBy(auditLogs.createdAt);
  expect(audits.map((a) => [a.action, a.details])).toEqual([
    ["curfew_changed", { old_curfew: null, new_curfew: "21:30" }],
    ["curfew_changed", { old_curfew: "21:30", new_curfew: null }],
  ]);
});

it.each(["24:00", "9:00", "21:00:00", "", 21])("refuses %j as a curfew", async (curfew) => {
  expect(await patch({ curfew })).toBe(400);
});

it("refuses other roles and admins without a hostel", async () => {
  requireUserMock.mockResolvedValue({ ok: true, userId: "x", role: "admin", hostelId: null });
  expect([(await GET()).status, await change(30)]).toEqual([403, 403]);
  requireUserMock.mockResolvedValue({ ok: false, response: Response.json({}, { status: 403 }) });
  expect([(await GET()).status, await change(30)]).toEqual([403, 403]);
  expect(requireUserMock).toHaveBeenCalledWith(["admin"]);
});
