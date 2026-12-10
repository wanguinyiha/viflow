import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { rateLimit, resetRateLimits } from "@/lib/rate-limit";

describe("rateLimit", () => {
  beforeEach(() => {
    resetRateLimits();
    delete process.env.RATE_LIMIT_DISABLED;
  });

  afterEach(() => {
    resetRateLimits();
    delete process.env.RATE_LIMIT_DISABLED;
  });

  it("allows up to the limit, then blocks with a Retry-After", () => {
    const now = 1_000_000;
    for (let i = 0; i < 4; i++) {
      expect(rateLimit("login:1.2.3.4", 4, 60_000, now).ok).toBe(true);
    }
    const blocked = rateLimit("login:1.2.3.4", 4, 60_000, now);
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it("resets once the window elapses", () => {
    const now = 1_000_000;
    expect(rateLimit("k", 1, 60_000, now).ok).toBe(true);
    expect(rateLimit("k", 1, 60_000, now).ok).toBe(false);
    expect(rateLimit("k", 1, 60_000, now + 60_001).ok).toBe(true);
  });

  it("tracks keys independently", () => {
    const now = 1_000_000;
    expect(rateLimit("ip-a", 1, 60_000, now).ok).toBe(true);
    expect(rateLimit("ip-a", 1, 60_000, now).ok).toBe(false);
    expect(rateLimit("ip-b", 1, 60_000, now).ok).toBe(true);
  });

  it("can be disabled via RATE_LIMIT_DISABLED", () => {
    process.env.RATE_LIMIT_DISABLED = "1";
    for (let i = 0; i < 50; i++) {
      expect(rateLimit("k", 1, 60_000).ok).toBe(true);
    }
  });
});
