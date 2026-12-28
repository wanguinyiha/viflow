import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { POST } from "@/app/api/admin/crud/route";
import { db } from "@/lib/db";
import { auditLogs, profiles, rooms } from "@/lib/db/schema";
import {
  createResidentWithRoom,
  createRoom,
  createUser,
  resetDb,
  TEST_HOSTEL_ID,
} from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

function post(body: unknown) {
  return new Request("http://localhost/api/admin/crud", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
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

describe("POST /api/admin/crud", () => {
  it("passes through the 401 when unauthenticated", async () => {
    deny(401, "Authentication required");
    const res = await POST(post({ action: "create_user" }));
    expect(res.status).toBe(401);
  });

  it("blocks a guard from an admin-only action with 403", async () => {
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
    allow("admin", "a1");
    const res = await POST(post({ action: "teleport" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unknown action" });
  });

  it("refuses to delete an occupied room", async () => {
    const { room } = await createResidentWithRoom();
    allow("admin", "a1");
    const res = await POST(post({ action: "delete_room", roomId: room.id }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Cannot delete occupied room" });
    const rows = await db.select().from(rooms).where(eq(rooms.id, room.id));
    expect(rows).toHaveLength(1);
  });

  it("deletes an empty room", async () => {
    const room = await createRoom();
    allow("admin", "a1");
    const res = await POST(post({ action: "delete_room", roomId: room.id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    const rows = await db.select().from(rooms).where(eq(rooms.id, room.id));
    expect(rows).toHaveLength(0);
  });

  it("returns 400 when creating a room without a room number", async () => {
    allow("admin", "a1");
    const res = await POST(post({ action: "create_room", block: "A" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Room number and block required",
    });
  });

  it("creates a guard user and audits the action", async () => {
    const admin = await createUser({ role: "admin" });
    allow("admin", admin.id);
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

    const [saved] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, "guard@example.com"));
    expect(saved).toBeDefined();
    expect(saved).toMatchObject({
      fullName: "Guard One",
      role: "guard",
    });
    expect(saved.passwordHash).toBeTruthy();
    expect(body.user).toEqual({ id: saved.id, email: "guard@example.com" });

    const audits = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, "user_created"));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      entityType: "profile",
      entityId: saved.id,
      userId: admin.id,
      details: {
        email: "guard@example.com",
        full_name: "Guard One",
        role: "guard",
      },
    });
  });

  it("returns 400 when creating a resident without a room", async () => {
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
