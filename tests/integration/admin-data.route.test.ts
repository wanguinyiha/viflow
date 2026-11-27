import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";
import { GET } from "@/app/api/admin/data/route";
import { createFakeSupabase } from "../helpers/fake-supabase";

const { requireUserMock, dbMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
  dbMock: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));
vi.mock("@/lib/supabaseServer", () => ({ getSupabaseAdmin: dbMock }));

function get(query: string) {
  return new Request(`http://localhost/api/admin/data${query}`);
}

function db(scripts: Parameters<typeof createFakeSupabase>[0] = {}) {
  const fake = createFakeSupabase(scripts);
  dbMock.mockReturnValue(fake);
  return fake;
}

function deny(status: number, error: string) {
  requireUserMock.mockResolvedValue({
    ok: false,
    response: NextResponse.json({ error }, { status }),
  });
}

function allow(role: string, userId = "u1") {
  requireUserMock.mockResolvedValue({ ok: true, userId, role });
}

beforeEach(() => {
  requireUserMock.mockReset();
  dbMock.mockReset();
});

describe("GET /api/admin/data", () => {
  it("passes through the 403 when a non-admin calls it", async () => {
    db();
    deny(403, "Insufficient permissions");
    const res = await GET(get("?type=stats"));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Insufficient permissions" });
  });

  it("rejects an unknown type with 400", async () => {
    db();
    allow("admin");
    const res = await GET(get("?type=dragons"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unknown type" });
  });

  it("returns a zeroed stats payload when the database is empty", async () => {
    db();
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

  it("clamps limit above 200 down to 200", async () => {
    const fake = db();
    allow("admin");
    const res = await GET(get("?type=users&limit=500"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ users: [], total: 0 });
    const range = fake.callsFor("profiles", "range")[0];
    expect(range).toBeDefined();
    expect(range.args).toEqual([0, 199]);
  });

  it("returns users filtered by role", async () => {
    const fake = db();
    allow("admin");
    const res = await GET(get("?type=users&role=resident"));
    expect(res.status).toBe(200);
    const roleFilter = fake
      .callsFor("profiles", "eq")
      .find((call) => call.args[0] === "role");
    expect(roleFilter).toBeDefined();
    expect(roleFilter?.args[1]).toBe("resident");
  });
});
