import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { requireUser } from "@/lib/api-auth";

const { getUserMock, singleMock, cookiesMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
  singleMock: vi.fn(),
  cookiesMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getUser: getUserMock },
    from: () => ({
      select: () => ({
        eq: () => ({ single: singleMock }),
      }),
    }),
  }),
}));

const savedUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

beforeEach(() => {
  cookiesMock.mockResolvedValue({ getAll: () => [], set: () => {} });
  getUserMock.mockReset();
  singleMock.mockReset();
});

afterEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = savedUrl;
});

describe("requireUser", () => {
  it("returns 500 when the server config is missing", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const result = await requireUser();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(500);
      expect(await result.response.json()).toEqual({
        error: "Server configuration error",
      });
    }
  });

  it("returns 401 when there is no session", async () => {
    getUserMock.mockResolvedValue({
      data: { user: null },
      error: { message: "no session" },
    });
    const result = await requireUser();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      expect(await result.response.json()).toEqual({
        error: "Authentication required",
      });
    }
  });

  it("returns 403 when the role is not allowed", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u1" } },
      error: null,
    });
    singleMock.mockResolvedValue({ data: { role: "visitor" }, error: null });
    const result = await requireUser(["admin"]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(403);
      expect(await result.response.json()).toEqual({
        error: "Insufficient permissions",
      });
    }
  });

  it("returns ok with the matching role", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u1" } },
      error: null,
    });
    singleMock.mockResolvedValue({ data: { role: "admin" }, error: null });
    const result = await requireUser(["admin"]);
    expect(result).toEqual({ ok: true, userId: "u1", role: "admin" });
  });

  it("falls back to the visitor role when the profile row is missing", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u1" } },
      error: null,
    });
    singleMock.mockResolvedValue({ data: null, error: { message: "no row" } });
    const result = await requireUser(["visitor"]);
    expect(result).toEqual({ ok: true, userId: "u1", role: "visitor" });
  });
});
