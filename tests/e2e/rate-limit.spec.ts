import { test, expect } from "@playwright/test";

test.describe("rate limiting", () => {
  test("forgot-password answers 429 after repeated attempts", async ({
    request,
  }) => {
    let limited = false;
    for (let i = 0; i < 6; i++) {
      const res = await request.post("/api/auth/forgot-password", {
        data: { email: `rate-probe-${i}@example.com` },
      });
      // Never a server error — the brake answers 429, not a crash
      expect(res.status()).toBeLessThan(500);
      if (res.status() === 429) {
        expect(res.headers()["retry-after"]).toBeTruthy();
        limited = true;
        break;
      }
    }
    expect(limited).toBe(true);
  });
});
