import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";
import { POST } from "@/app/api/admin/crud/route";
import { createFakeSupabase } from "../helpers/fake-supabase";

const { requireUserMock, dbMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
  dbMock: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));
vi.mock("@/lib/supabaseServer", () => ({ getSupabaseAdmin: dbMock }));

function post(body: unknown) {
  return new Request("http://localhost/api/admin/crud", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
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

describe("POST /api/admin/crud", () => {
  it("passes through the 401 when unauthenticated", async () => {
    db();
    deny(401, "Authentication required");
    const res = await POST(post({ action: "create_user" }));
    expect(res.status).toBe(401);
  });

  it("blocks a guard from an admin-only action with 403", async () => {
    db();
    allow("guard", "g1");
    const res = await POST(
      post({
        action: "create_user",
        email: "x@example.com",
        password: "pw",
        fullName: "X",
        role: "visitor",
      })
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Insufficient permissions" });
  });

  it("rejects an unknown action with 400", async () => {
    db();
    allow("admin", "a1");
    const res = await POST(post({ action: "teleport" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unknown action" });
  });

  it("refuses to delete an occupied room", async () => {
    const fake = db({ resident_profiles: { data: { id: "rp1" } } });
    allow("admin", "a1");
    const res = await POST(post({ action: "delete_room", roomId: "room1" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Cannot delete occupied room" });
    expect(fake.callsFor("rooms", "delete")).toHaveLength(0);
  });

  it("deletes an empty room", async () => {
    const fake = db({ resident_profiles: { data: null } });
    allow("admin", "a1");
    const res = await POST(post({ action: "delete_room", roomId: "room1" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(fake.callsFor("rooms", "delete")).toHaveLength(1);
  });

  it("returns 400 when creating a room without a room number", async () => {
    db();
    allow("admin", "a1");
    const res = await POST(post({ action: "create_room", block: "A" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Room number and block required",
    });
  });

  it("creates a guard user and audits the action", async () => {
    const fake = db();
    allow("admin", "a1");
    const res = await POST(
      post({
        action: "create_user",
        email: "guard@example.com",
        password: "secret123",
        fullName: "Guard One",
        role: "guard",
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.user).toEqual({ id: "auth-user-1" });
    expect(fake.auth.admin.createUser).toHaveBeenCalledTimes(1);
    expect(fake.callsFor("profiles", "upsert")).toHaveLength(1);
    expect(fake.callsFor("audit_logs", "insert")).toHaveLength(1);
    expect(fake.callsFor("audit_logs", "insert")[0].args[0]).toMatchObject({
      action: "user_created",
      details: { email: "guard@example.com", role: "guard" },
    });
  });

  it("returns 400 when creating a resident without a room", async () => {
    db();
    allow("admin", "a1");
    const res = await POST(
      post({
        action: "create_user",
        email: "res@example.com",
        password: "secret123",
        fullName: "Res One",
        role: "resident",
      })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Room is required for residents" });
  });
});
