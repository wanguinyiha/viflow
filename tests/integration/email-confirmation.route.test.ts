// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { POST as createByAdmin } from "@/app/api/admin/crud/route";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { POST as confirm, PUT as sendAgain } from "@/app/api/me/email-confirmation/route";
import { GET as visitorData } from "@/app/api/visitor/data/route";
import { db } from "@/lib/db";
import { emailCodes, profiles } from "@/lib/db/schema";
import { sendPasswordReset } from "@/lib/password-reset";
import { passwordVersion } from "@/lib/password-version";
import { resetRateLimits } from "@/lib/rate-limit";
import { createUser, resetDb } from "../helpers/db";

const { authMock, codeMail, resetMail } = vi.hoisted(() => ({
  authMock: vi.fn(),
  codeMail: vi.fn(),
  resetMail: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/lib/email", () => ({
  sendConfirmationEmail: codeMail,
  sendPasswordResetEmail: resetMail,
}));
// Outside a server render React's cache() is not available.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));

const post = (body: unknown) =>
  new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
const lastCode = () => codeMail.mock.lastCall![1] as string;
const wrongCode = () => (lastCode() === "000000" ? "000001" : "000000");
const type = async (code: string) => (await confirm(post({ code }))).status;
const openDashboardData = async () =>
  (await visitorData(new NextRequest("http://localhost/api?type=profile"))).status;

async function login(id: string) {
  const [row] = await db.select().from(profiles).where(eq(profiles.id, id));
  authMock.mockResolvedValue({
    user: { id, role: row.role, passwordVersion: passwordVersion(row.passwordChangedAt) },
  });
  return row;
}
async function signUp(email = "new@test.local") {
  const res = await register(
    post({ fullName: "New Person", email, password: "secret123", role: "visitor", consent: true })
  );
  expect(res.status).toBe(201);
  const [row] = await db.select().from(profiles).where(eq(profiles.email, email));
  return login(row.id);
}

beforeEach(async () => {
  vi.stubEnv("SMTP_HOST", "mail.test");
  vi.stubEnv("SMTP_USER", "viflow");
  vi.stubEnv("SMTP_PASSWORD", "secret");
  vi.stubEnv("AUTH_SECRET", "test-secret");
  codeMail.mockReset().mockResolvedValue({ error: null });
  resetMail.mockReset().mockResolvedValue({ error: null });
  resetRateLimits();
  await resetDb();
});
afterEach(() => vi.unstubAllEnvs());

describe("a new account", () => {
  it("opens only after the code from the email", async () => {
    const user = await signUp();
    expect(codeMail).toHaveBeenCalledWith("new@test.local", expect.stringMatching(/^\d{6}$/));
    expect(await openDashboardData()).toBe(403);
    expect(await type(wrongCode())).toBe(400);
    expect(await openDashboardData()).toBe(403);

    expect(await type(` ${lastCode()} `)).toBe(200);
    expect(await openDashboardData()).toBe(200);
    expect((await login(user.id)).emailVerifiedAt).toBeInstanceOf(Date);
    expect(await db.select().from(emailCodes)).toHaveLength(0);
  });

  it("stores the code only as a keyed hash", async () => {
    await signUp();
    const [stored] = await db.select().from(emailCodes);
    expect(JSON.stringify(stored)).not.toContain(lastCode());
    expect(stored.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("allows five guesses per code, also when they arrive together", async () => {
    await signUp();
    const wrong = wrongCode();
    await Promise.all(Array.from({ length: 8 }, () => type(wrong)));
    expect(await type(lastCode())).toBe(400);
    expect(await openDashboardData()).toBe(403);
    expect((await sendAgain()).status).toBe(200);
    expect(await type(lastCode())).toBe(200);
  });

  it("refuses an old, an expired and someone else's code", async () => {
    await signUp("other@test.local");
    const theirs = lastCode();
    await signUp();
    const first = lastCode();
    if (theirs !== first) expect(await type(theirs)).toBe(400);

    await sendAgain();
    if (lastCode() !== first) expect(await type(first)).toBe(400);
    await db.update(emailCodes).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await type(lastCode())).toBe(400);
    expect(await openDashboardData()).toBe(403);
  });

  it("can ask for five codes an hour, and hears when sending fails", async () => {
    await signUp();
    codeMail.mockResolvedValueOnce({ error: new Error("down") });
    expect((await sendAgain()).status).toBe(502);
    for (let i = 0; i < 4; i++) expect((await sendAgain()).status).toBe(200);
    expect((await sendAgain()).status).toBe(429);
  });

  it("is still created when the mail server is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    codeMail.mockRejectedValue(new Error("down"));
    await signUp();
    expect(await openDashboardData()).toBe(403);
  });
});

it("without email settings nobody is held up", async () => {
  vi.stubEnv("SMTP_HOST", "");
  await signUp();
  expect(codeMail).not.toHaveBeenCalled();
  expect(await openDashboardData()).toBe(200);
});

it("a password set through an emailed link confirms the address", async () => {
  const user = await signUp();
  await sendPasswordReset(user);
  const token = new URL(resetMail.mock.lastCall![1]).searchParams.get("token");
  expect((await resetPassword(post({ token, password: "new-secret" }))).status).toBe(200);
  await login(user.id);
  expect(await openDashboardData()).toBe(200);
});

it("accounts made by an admin are confirmed", async () => {
  const admin = await createUser({ role: "admin", emailVerifiedAt: new Date() });
  await login(admin.id);
  const res = await createByAdmin(
    post({ action: "create_user", email: "g@test.local", password: "secret123", fullName: "Guard", role: "guard" })
  );
  expect(res.status).toBe(201);
  const [guard] = await db.select().from(profiles).where(eq(profiles.email, "g@test.local"));
  expect(guard.emailVerifiedAt).toBeInstanceOf(Date);
});

it("nobody can confirm without being logged in", async () => {
  authMock.mockResolvedValue(null);
  expect([await type("123456"), (await sendAgain()).status]).toEqual([401, 401]);
});
