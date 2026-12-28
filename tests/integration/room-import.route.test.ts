// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { POST } from "@/app/api/admin/rooms/import/route";
import { db } from "@/lib/db";
import { auditLogs, hostels, rooms } from "@/lib/db/schema";
import { createRoom, createUser, resetDb, TEST_HOSTEL_ID } from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

const FILE = "block,room_number,floor,capacity\nA,04,1,2\nA,5,1,2\nC,C-1,1,\n";

async function send(body: unknown) {
  const res = await POST(
    new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) })
  );
  return { status: res.status, body: await res.json() };
}
const allRooms = () => db.select().from(rooms).where(eq(rooms.hostelId, TEST_HOSTEL_ID));

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
  const admin = await createUser({ role: "admin" });
  requireUserMock.mockResolvedValue({
    ok: true, userId: admin.id, role: "admin", hostelId: TEST_HOSTEL_ID,
  });
});

it("a preview changes nothing; saving adds only the new rooms", async () => {
  await createRoom({ block: "A", roomNumber: "A-04", capacity: 4 });
  // Another hostel's rooms neither count nor change.
  const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
  await createRoom({ hostelId: other.id, block: "A", roomNumber: "5" });

  const preview = await send({ csv: FILE, save: false });
  expect(preview.status).toBe(200);
  expect(preview.body.skipped).toBe(1);
  expect(preview.body.added.map((r: { line: number }) => r.line)).toEqual([3, 4]);
  expect(await allRooms()).toHaveLength(1);

  expect((await send({ csv: FILE, save: true })).status).toBe(201);
  const saved = (await allRooms()).map((r) => [r.block, r.roomNumber, r.floor, r.capacity, r.isOccupied]);
  expect(saved.sort()).toEqual([
    ["A", "5", 1, 2, false],
    ["A", "A-04", expect.any(Number), 4, false],
    ["C", "1", 1, 4, false],
  ]);
  const [audit] = await db.select().from(auditLogs);
  expect(audit).toMatchObject({
    action: "rooms_imported",
    hostelId: TEST_HOSTEL_ID,
    details: { added: 2, skipped: 1 },
  });
});

it("one bad line stops the whole file", async () => {
  const res = await send({ csv: `${FILE}A,6,x,2\n`, save: true });
  expect(res.status).toBe(400);
  expect(res.body.errors).toEqual([{ line: 5, message: "Floor must be a whole number" }]);
  expect(await allRooms()).toHaveLength(0);
});

it("the same file sent twice at once is added once", async () => {
  // Different spellings, which the unique index alone would let through.
  const other = FILE.replace("A,5", "A,05");
  const results = await Promise.all([FILE, other].map((csv) => send({ csv, save: true })));
  expect(results.map((r) => r.status)).toEqual([201, 201]);
  expect(await allRooms()).toHaveLength(3);
});

it("refuses other roles, accounts without a hostel, and huge files", async () => {
  expect((await send({ csv: "x".repeat(200_001), save: false })).status).toBe(400);
  requireUserMock.mockResolvedValue({ ok: true, userId: "x", role: "admin", hostelId: null });
  expect((await send({ csv: FILE, save: true })).status).toBe(403);
  requireUserMock.mockResolvedValue({ ok: false, response: Response.json({}, { status: 403 }) });
  expect((await send({ csv: FILE, save: true })).status).toBe(403);
  expect(requireUserMock).toHaveBeenLastCalledWith(["admin"]);
  expect(await db.select().from(rooms)).toHaveLength(0);
});
