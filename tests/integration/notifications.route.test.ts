import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { GET, POST, PATCH } from "@/app/api/notifications/route";
import { db } from "@/lib/db";
import { notifications } from "@/lib/db/schema";
import { createUser, resetDb, TEST_HOSTEL_ID } from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

function jsonRequest(url: string, method: string, body: unknown) {
  return new NextRequest(url, {
    method,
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

function allow(role: string, userId: string) {
  requireUserMock.mockResolvedValue({ ok: true, userId, role, hostelId: TEST_HOSTEL_ID });
}

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
});

describe("GET /api/notifications", () => {
  it("passes through the 401 when unauthenticated", async () => {
    deny(401, "Authentication required");
    const res = await GET(new NextRequest("http://localhost/api/notifications?userId=u1"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Authentication required" });
  });

  it("returns 400 when userId is missing", async () => {
    allow("admin", "admin-1");
    const res = await GET(new NextRequest("http://localhost/api/notifications"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "userId required" });
  });

  it("returns 403 when a non-admin requests someone else's notifications", async () => {
    const other = await createUser({ role: "resident" });
    allow("resident", "u1");
    const res = await GET(
      new NextRequest(`http://localhost/api/notifications?userId=${other.id}`)
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Insufficient permissions" });
  });

  it("returns the notification list with an unread count", async () => {
    const target = await createUser({ role: "resident" });
    const other = await createUser({ role: "resident" });
    await db.insert(notifications).values([
      { userId: target.id, title: "First", message: "a", type: "general", read: false },
      { userId: target.id, title: "Second", message: "b", type: "general", read: true },
      { userId: other.id, title: "Other", message: "c", type: "general", read: false },
    ]);
    allow("admin", "admin-1");
    const res = await GET(
      new NextRequest(`http://localhost/api/notifications?userId=${target.id}&limit=15`)
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.unread_count).toBe(1);
    expect(body.data).toHaveLength(2);
    expect(new Set(body.data.map((n: { title: string }) => n.title))).toEqual(
      new Set(["First", "Second"])
    );
    expect(body.data[0]).not.toHaveProperty("password_hash");
  });
});

describe("POST /api/notifications", () => {
  it("passes through the 403 when the role gate rejects the caller", async () => {
    deny(403, "Insufficient permissions");
    const res = await POST(
      jsonRequest("http://localhost/api/notifications", "POST", {
        userId: "u1",
        title: "T",
        message: "M",
      })
    );
    expect(res.status).toBe(403);
  });

  it("returns 400 when title or message is missing", async () => {
    const user = await createUser({ role: "admin" });
    allow("admin", user.id);
    const res = await POST(
      jsonRequest("http://localhost/api/notifications", "POST", {
        userId: user.id,
        title: "T",
      })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "userId, title, and message required",
    });
  });

  it("lets a guard create a notification for themselves", async () => {
    const guard = await createUser({ role: "guard" });
    allow("guard", guard.id);
    const res = await POST(
      jsonRequest("http://localhost/api/notifications", "POST", {
        userId: guard.id,
        title: "T",
        message: "M",
        type: "visit_approved",
        kind: "notification",
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });

    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, guard.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: "T",
      message: "M",
      type: "visit_approved",
      kind: "notification",
      read: false,
    });
  });

  it("blocks a resident from posting to another user", async () => {
    const resident = await createUser({ role: "resident" });
    const other = await createUser({ role: "resident" });
    allow("resident", resident.id);
    const res = await POST(
      jsonRequest("http://localhost/api/notifications", "POST", {
        userId: other.id,
        title: "T",
        message: "M",
      })
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Insufficient permissions" });
  });
});

describe("PATCH /api/notifications", () => {
  it("returns 400 when userId is missing", async () => {
    allow("admin", "admin-1");
    const res = await PATCH(
      jsonRequest("http://localhost/api/notifications", "PATCH", { ids: ["n1"] })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "userId required" });
  });

  it("marks only the listed ids as read", async () => {
    const user = await createUser({ role: "resident" });
    const [n1, n2, n3] = await db
      .insert(notifications)
      .values([
        { userId: user.id, title: "1", message: "m", type: "general" },
        { userId: user.id, title: "2", message: "m", type: "general" },
        { userId: user.id, title: "3", message: "m", type: "general" },
      ])
      .returning();
    allow("resident", user.id);
    const res = await PATCH(
      jsonRequest("http://localhost/api/notifications", "PATCH", {
        userId: user.id,
        ids: [n1.id, n2.id],
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });

    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, user.id));
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.read]));
    expect(byId[n1.id]).toBe(true);
    expect(byId[n2.id]).toBe(true);
    expect(byId[n3.id]).toBe(false);
  });

  it("marks all unread notifications when no ids are given", async () => {
    const user = await createUser({ role: "resident" });
    await db.insert(notifications).values([
      { userId: user.id, title: "1", message: "m", type: "general", read: false },
      { userId: user.id, title: "2", message: "m", type: "general", read: false },
      {
        userId: user.id,
        title: "3",
        message: "m",
        type: "general",
        read: true,
      },
    ]);
    allow("resident", user.id);
    const res = await PATCH(
      jsonRequest("http://localhost/api/notifications", "PATCH", {
        userId: user.id,
      })
    );
    expect(res.status).toBe(200);

    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, user.id));
    expect(rows.every((r) => r.read)).toBe(true);
  });
});
