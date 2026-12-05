import { describe, it, expect, vi, beforeEach } from "vitest";
import { requireUser } from "@/lib/api-auth";

const { getSessionUserMock } = vi.hoisted(() => ({
  getSessionUserMock: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getSessionUser: getSessionUserMock }));

function sessionUser(
  overrides: Partial<{
    userId: string;
    role: string;
    fullName: string;
    email: string;
    hostelId: string | null;
  }> = {}
) {
  return {
    userId: "u1",
    role: "admin",
    fullName: "Test User",
    email: "u1@test.local",
    hostelId: null as string | null,
    ...overrides,
  };
}

beforeEach(() => {
  getSessionUserMock.mockReset();
});

describe("requireUser", () => {
  it("returns 500 when the session lookup throws", async () => {
    getSessionUserMock.mockRejectedValue(new Error("auth misconfigured"));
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
    getSessionUserMock.mockResolvedValue(null);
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
    getSessionUserMock.mockResolvedValue(sessionUser({ role: "visitor" }));
    const result = await requireUser(["admin"]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(403);
      expect(await result.response.json()).toEqual({
        error: "Insufficient permissions",
      });
    }
  });

  it("returns ok with the full session user when the role matches", async () => {
    getSessionUserMock.mockResolvedValue(sessionUser());
    const result = await requireUser(["admin"]);
    expect(result).toEqual({
      ok: true,
      userId: "u1",
      role: "admin",
      fullName: "Test User",
      email: "u1@test.local",
      hostelId: null,
    });
  });

  it("allows any role when no roles argument is given", async () => {
    getSessionUserMock.mockResolvedValue(sessionUser({ role: "guard" }));
    const result = await requireUser();
    expect(result).toEqual({
      ok: true,
      userId: "u1",
      role: "guard",
      fullName: "Test User",
      email: "u1@test.local",
      hostelId: null,
    });
  });
});
