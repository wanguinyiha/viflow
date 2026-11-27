import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { GET, POST, PATCH } from "@/app/api/notifications/route";
import { createFakeSupabase } from "../helpers/fake-supabase";

const { requireUserMock, dbMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
  dbMock: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));
vi.mock("@/lib/supabaseServer", () => ({ getSupabaseAdmin: dbMock }));

function jsonRequest(url: string, method: string, body: unknown) {
  return new Request(url, {
    method,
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

describe("GET /api/notifications", () => {
  it("passes through the 401 when unauthenticated", async () => {
    db();
    deny(401, "Authentication required");
    const res = await GET(new NextRequest("http://localhost/api/notifications?userId=u1"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Authentication required" });
  });

  it("returns 400 when userId is missing", async () => {
    db();
    allow("admin");
    const res = await GET(new NextRequest("http://localhost/api/notifications"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "userId required" });
  });

  it("returns 403 when a non-admin requests someone else's notifications", async () => {
    db();
    allow("resident", "u1");
    const res = await GET(
      new NextRequest("http://localhost/api/notifications?userId=u2")
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Insufficient permissions" });
  });

  it("returns the notification list for an allowed request", async () => {
    db({ notifications: { data: [{ id: "n1", title: "Hi" }] } });
    allow("admin", "u1");
    const res = await GET(
      new NextRequest("http://localhost/api/notifications?userId=u2")
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: [{ id: "n1", title: "Hi" }] });
  });
});

describe("POST /api/notifications", () => {
  it("passes through the 403 when the role gate rejects the caller", async () => {
    db();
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
    db();
    allow("admin");
    const res = await POST(
      jsonRequest("http://localhost/api/notifications", "POST", {
        userId: "u1",
        title: "T",
      })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "userId, title, and message required",
    });
  });

  it("lets a guard create a notification for themselves", async () => {
    const fake = db();
    allow("guard", "g1");
    const res = await POST(
      jsonRequest("http://localhost/api/notifications", "POST", {
        userId: "g1",
        title: "T",
        message: "M",
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    const insert = fake.callsFor("notifications", "insert")[0];
    expect(insert.args[0]).toMatchObject({ user_id: "g1", title: "T", message: "M" });
  });

  it("blocks a resident from posting to another user", async () => {
    db();
    allow("resident", "u1");
    const res = await POST(
      jsonRequest("http://localhost/api/notifications", "POST", {
        userId: "u2",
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
    db();
    allow("admin");
    const res = await PATCH(
      jsonRequest("http://localhost/api/notifications", "PATCH", { ids: ["n1"] })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "userId required" });
  });

  it("marks only the listed ids as read", async () => {
    const fake = db();
    allow("resident", "u1");
    const res = await PATCH(
      jsonRequest("http://localhost/api/notifications", "PATCH", {
        userId: "u1",
        ids: ["n1", "n2"],
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(fake.callsFor("notifications", "in")).toHaveLength(1);
    expect(fake.callsFor("notifications", "update")[0].args[0]).toEqual({
      read: true,
    });
  });

  it("marks all unread notifications when no ids are given", async () => {
    const fake = db();
    allow("resident", "u1");
    const res = await PATCH(
      jsonRequest("http://localhost/api/notifications", "PATCH", {
        userId: "u1",
      })
    );
    expect(res.status).toBe(200);
    const unreadFilter = fake
      .callsFor("notifications", "eq")
      .find((call) => call.args[0] === "read");
    expect(unreadFilter).toBeDefined();
    expect(unreadFilter?.args[1]).toBe(false);
  });
});
