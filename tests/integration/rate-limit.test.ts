// @vitest-environment node
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/[...nextauth]/route";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { POST as signup } from "@/app/api/auth/register/route";
import { POST as registerVisitor } from "@/app/api/visitor/register/route";
import { db } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";
import { checkLogin } from "@/lib/login";
import { clearRateLimit, deleteOldRateLimits, rateLimit } from "@/lib/rate-limit";
import { createUser, resetDb } from "../helpers/db";

const { sendEmailMock } = vi.hoisted(() => ({ sendEmailMock: vi.fn() }));
vi.mock("@/auth", () => ({ handlers: { GET: vi.fn(), POST: async () => new Response("ok") } }));
vi.mock("@/lib/email", () => ({ sendPasswordResetEmail: sendEmailMock }));

const MINUTE = 60_000;
const PASSWORD = "right-password";

beforeEach(async () => {
  sendEmailMock.mockReset().mockResolvedValue({ error: null });
  await resetDb();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("counting attempts", () => {
  it("allows up to the limit, then says how long to wait", async () => {
    const now = new Date();
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await rateLimit("k", 3, MINUTE, now));
    expect(results.map((r) => [r.ok, r.remaining])).toEqual([[true, 2], [true, 1], [true, 0], [false, 0]]);
    const later = await rateLimit("k", 3, MINUTE, new Date(now.getTime() + 20_000));
    expect(later).toEqual({ ok: false, remaining: 0, retryAfterSeconds: 40 });
  });

  it("starts again after the period, also after many refusals", async () => {
    const now = new Date();
    for (let i = 0; i < 10; i++) await rateLimit("k", 1, MINUTE, now);
    const after = (ms: number) => new Date(now.getTime() + ms);
    expect((await rateLimit("k", 1, MINUTE, after(MINUTE))).ok).toBe(true);
    expect((await rateLimit("k", 1, MINUTE, after(MINUTE + 1))).ok).toBe(false);
  });

  it("counts attempts made at the same moment", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => rateLimit("k", 5, MINUTE)));
    expect(results.filter((r) => r.ok)).toHaveLength(5);
  });

  it("keeps keys apart, unreadable, and only as long as needed", async () => {
    const now = new Date();
    await rateLimit("login:asha@test.local", 1, MINUTE, now);
    expect((await rateLimit("other", 1, 2 * MINUTE, now)).ok).toBe(true);
    expect(JSON.stringify(await db.select().from(rateLimits))).not.toContain("asha");

    await deleteOldRateLimits(new Date(now.getTime() + MINUTE));
    expect(await db.select().from(rateLimits)).toHaveLength(1);
    await clearRateLimit("other");
    expect(await db.select().from(rateLimits)).toEqual([]);
  });

  it("does not add its own failure when the database is away", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(db, "insert").mockImplementation(() => {
      throw new Error("no database");
    });
    expect((await rateLimit("k", 1, MINUTE)).ok).toBe(true);
    expect(error).toHaveBeenCalled();
  });
});

describe("in front of the login", () => {
  const attempt = async (forwarded: string) =>
    (
      await login(
        new NextRequest("http://localhost/api/auth/callback/credentials", {
          method: "POST",
          headers: { "x-forwarded-for": forwarded },
        })
      )
    ).status;

  it("a made-up address does not give new attempts", async () => {
    for (let i = 0; i < 40; i++) expect(await attempt(`10.0.0.${i}, 9.9.9.9`)).toBe(200);
    expect(await attempt("10.0.0.99, 9.9.9.9")).toBe(429);
    expect(await attempt("10.0.0.99, 8.8.8.8")).toBe(200);
  });
});

it.each([
  ["signup", signup, 30],
  ["forgotten password", forgotPassword, 5],
  ["password reset", resetPassword, 10],
  ["visitor registration", registerVisitor, 20],
] as const)("one address can call %s only so often", async (_name, route, limit) => {
  const call = async () =>
    (await route(new Request("http://localhost/api", { method: "POST", body: "not json" }))).status;
  for (let i = 0; i < limit; i++) expect(await call()).not.toBe(429);
  expect(await call()).toBe(429);
});

describe("guessing one account's password", () => {
  // The cheapest hash: these tests check many passwords.
  const account = async () =>
    createUser({ email: "Asha@test.local", passwordHash: await bcrypt.hash(PASSWORD, 4) });
  const guess = async (times: number) => {
    for (let i = 0; i < times; i++) expect(await checkLogin("asha@test.local", "wrong")).toBeNull();
  };

  it("stops after 20 wrong ones, even with the right one", async () => {
    const user = await account();
    await guess(19);
    expect(await checkLogin("ASHA@test.local", PASSWORD)).toMatchObject({ id: user.id });
    // Getting in clears the count.
    await guess(20);
    expect(await checkLogin("asha@test.local", PASSWORD)).toBe("limited");
  });

  it("resetting the password lets the owner in at once", async () => {
    const user = await account();
    await guess(20);
    expect(await checkLogin("asha@test.local", PASSWORD)).toBe("limited");
    const request = (body: unknown) =>
      new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
    await forgotPassword(request({ email: "asha@test.local" }));
    const token = new URL(sendEmailMock.mock.calls[0][1]).searchParams.get("token");
    expect((await resetPassword(request({ token, password: "new-password" }))).status).toBe(200);
    expect(await checkLogin("asha@test.local", "new-password")).toMatchObject({ id: user.id });
  });

  it("refuses unknown and deactivated accounts", async () => {
    await createUser({
      email: "gone@test.local", passwordHash: await bcrypt.hash(PASSWORD, 4), deactivatedAt: new Date(),
    });
    expect(await checkLogin("gone@test.local", PASSWORD)).toBeNull();
    expect(await checkLogin("nobody@test.local", PASSWORD)).toBeNull();
  });
});

it("one mailbox gets at most five reset links an hour, with the same answer", async () => {
  await createUser({ email: "asha@test.local" });
  const ask = (address: string) =>
    forgotPassword(
      new Request("http://localhost/api", {
        method: "POST", headers: { "x-forwarded-for": address }, body: JSON.stringify({ email: "asha@test.local" }),
      })
    );
  for (let i = 0; i < 7; i++) {
    const res = await ask(`9.9.9.${i}`);
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
  }
  expect(sendEmailMock).toHaveBeenCalledTimes(5);

  // One address may ask five times, whatever mailbox it names.
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await ask("8.8.8.8")).status);
  expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
});
