import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";
import { GET } from "@/app/api/admin/data/route";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import { createUser, resetDb, TEST_HOSTEL_ID } from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

function get(query: string) {
  return new Request(`http://localhost/api/admin/data${query}`);
}

function deny(status: number, error: string) {
  requireUserMock.mockResolvedValue({
    ok: false,
    response: NextResponse.json({ error }, { status }),
  });
}

function allow(role: string, userId = "u1") {
  requireUserMock.mockResolvedValue({ ok: true, userId, role, hostelId: TEST_HOSTEL_ID });
}

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
});

describe("GET /api/admin/data", () => {
  it("passes through the 403 when a non-admin calls it", async () => {
    deny(403, "Insufficient permissions");
    const res = await GET(get("?type=stats"));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Insufficient permissions" });
  });

  it("rejects an unknown type with 400", async () => {
    allow("admin");
    const res = await GET(get("?type=dragons"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unknown type" });
  });

  it("returns a zeroed stats payload when the database is empty", async () => {
    allow("admin");
    const res = await GET(get("?type=stats"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      totalVisitors: 0,
      totalResidents: 0,
      totalGuards: 0,
      activeVisits: 0,
      todaysVisits: 0,
      pendingVerifications: 0,
      flaggedActivity: 0,
      roomsOccupied: 0,
      totalRooms: 0,
      pendingInvitations: 0,
    });
  });

  it("sends the dashboard the same numbers as the separate requests", async () => {
    await createUser({ role: "guard" });
    allow("admin");
    const overview = await (await GET(get("?type=overview&days=7"))).json();
    expect(overview.stats.totalGuards).toBe(1);
    expect(overview.stats).toEqual(await (await GET(get("?type=stats"))).json());
    expect(overview.analytics).toEqual(await (await GET(get("?type=analytics&days=7"))).json());
  });

  it("clamps limit above 200 down to 200", async () => {
    await db.insert(profiles).values(
      Array.from({ length: 201 }, (_, i) => ({
        fullName: `Bulk User ${i}`,
        email: `bulk-${i}@test.local`,
        hostelId: TEST_HOSTEL_ID,
      }))
    );
    allow("admin");
    const res = await GET(get("?type=users&limit=500"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.users).toHaveLength(200);
    expect(body.total).toBe(201);
  });

  it("returns users filtered by role", async () => {
    await createUser({ role: "resident" });
    await createUser({ role: "guard" });
    allow("admin");
    const res = await GET(get("?type=users&role=resident"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(1);
    expect(body.users).toHaveLength(1);
    expect(body.users[0].role).toBe("resident");
    expect(body.users[0].password_hash).toBeUndefined();
  });
});
