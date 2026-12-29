// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/admin/data/route";
import { db } from "@/lib/db";
import { auditLogs, hostels } from "@/lib/db/schema";
import { createUser, resetDb, TEST_HOSTEL_ID } from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

const search = async (query: Record<string, string>) => {
  const res = await GET(
    new Request(`http://localhost/api/admin/data?${new URLSearchParams({ type: "audit", ...query })}`)
  );
  return { status: res.status, ...(await res.json()) };
};
const found = async (query: Record<string, string>) =>
  (await search(query)).logs.map((log: { action: string }) => log.action);

beforeEach(async () => {
  await resetDb();
  requireUserMock.mockResolvedValue({ ok: true, userId: "x", role: "admin", hostelId: TEST_HOSTEL_ID });
  const wanjiru = await createUser({ role: "admin", fullName: "Wanjiru Otieno" });
  const guard = await createUser({ role: "guard", fullName: "100% Guard" });
  const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
  const log = (action: string, at: string, more: Partial<typeof auditLogs.$inferInsert> = {}) => ({
    action, entityType: "hostel", hostelId: TEST_HOSTEL_ID, createdAt: new Date(at), ...more,
  });
  await db.insert(auditLogs).values([
    log("roll_call_downloaded", "2030-05-01T12:00:00+03:00", { userId: wanjiru.id }),
    log("room_updated", "2030-05-02T00:30:00+03:00", { userId: guard.id }),
    log("id_document_viewed", "2030-05-02T23:59:00+03:00", { userId: guard.id, ipAddress: "10.0.0.7" }),
    log("room_deleted", "2030-05-03T00:00:00+03:00"),
    log("secret_of_another_hostel", "2030-05-02T12:00:00+03:00", { hostelId: other.id }),
  ]);
});

it("finds actions, people and addresses in the whole log", async () => {
  expect(await found({ q: "roll call" })).toEqual(["roll_call_downloaded"]);
  expect(await found({ q: "wanjiru" })).toEqual(["roll_call_downloaded"]);
  expect(await found({ q: "10.0.0.7" })).toEqual(["id_document_viewed"]);
  expect(await found({ action: "room_updated" })).toEqual(["room_updated"]);
  // % and _ are ordinary characters, not wildcards.
  expect(await found({ q: "100%" })).toEqual(["id_document_viewed", "room_updated"]);
  expect(await found({ q: "0%g" })).toEqual([]);
  expect(await found({ q: "_" })).toEqual([]);
});

it("filters by whole Kenyan days", async () => {
  expect(await found({ from: "2030-05-02", to: "2030-05-02" })).toEqual(["id_document_viewed", "room_updated"]);
  expect(await found({ from: "2030-05-03" })).toEqual(["room_deleted"]);
  expect((await search({ from: "soon" })).status).toBe(400);
  expect((await search({ to: "soon" })).status).toBe(400);
});

it("pages through the matches and never mentions another hostel", async () => {
  const first = await search({ limit: "3" });
  expect(first.total).toBe(4);
  expect(await found({ limit: "3", offset: "3" })).toEqual(["roll_call_downloaded"]);
  expect(first.actions).toEqual(["id_document_viewed", "roll_call_downloaded", "room_deleted", "room_updated"]);
  expect(await found({ q: "secret" })).toEqual([]);
});
