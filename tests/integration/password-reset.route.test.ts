// @vitest-environment node
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { POST as adminCrud } from "@/app/api/admin/crud/route";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { POST as myPasswordReset } from "@/app/api/me/password-reset/route";
import { db } from "@/lib/db";
import { passwordResetTokens, profiles } from "@/lib/db/schema";
import { passwordVersion } from "@/lib/password-version";
import { createUser, resetDb, TEST_HOSTEL_ID } from "../helpers/db";

const { authMock, sendEmailMock } = vi.hoisted(() => ({
  authMock: vi.fn(),
  sendEmailMock: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/lib/email", () => ({ sendPasswordResetEmail: sendEmailMock }));
// Outside a server render React's cache() is not available.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));

const { getSessionUser } = await import("@/lib/session");

function post(body: unknown) {
  return new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function addLink(userId: string, expiresInMs = 60_000) {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.insert(passwordResetTokens).values({
    userId,
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
    expiresAt: new Date(Date.now() + expiresInMs),
  });
  return token;
}

async function getProfile(id: string) {
  const [row] = await db.select().from(profiles).where(eq(profiles.id, id));
  return row;
}

/** Pretends the browser holds a session that was started just now. */
async function startSession(id: string) {
  const { role, passwordChangedAt } = await getProfile(id);
  authMock.mockResolvedValue({
    user: { id, role, passwordVersion: passwordVersion(passwordChangedAt) },
  });
}

beforeEach(async () => {
  authMock.mockReset().mockResolvedValue(null);
  sendEmailMock.mockReset().mockResolvedValue({ error: null });
  await resetDb();
});
afterEach(() => vi.restoreAllMocks());

describe("resetting a password", () => {
  it("ends sessions started with the old password, and allows new ones", async () => {
    const user = await createUser({ role: "resident" });
    await startSession(user.id);
    expect((await getSessionUser())?.userId).toBe(user.id);

    const res = await resetPassword(post({ token: await addLink(user.id), password: "new-secret" }));
    expect(res.status).toBe(200);
    expect(await bcrypt.compare("new-secret", (await getProfile(user.id)).passwordHash!)).toBe(true);
    expect(await getSessionUser()).toBeNull();

    await startSession(user.id);
    expect((await getSessionUser())?.userId).toBe(user.id);
  });

  it("leaves other people logged in", async () => {
    const user = await createUser({ role: "resident" });
    const other = await createUser({ role: "guard" });
    await startSession(other.id);

    await resetPassword(post({ token: await addLink(user.id), password: "new-secret" }));
    expect((await getSessionUser())?.userId).toBe(other.id);
  });

  it("accepts a link once, even when it is used twice at the same moment", async () => {
    const user = await createUser({ role: "resident" });
    const token = await addLink(user.id);

    const results = await Promise.all([
      resetPassword(post({ token, password: "first-one" })),
      resetPassword(post({ token, password: "second-one" })),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it("cancels the user's other links, and refuses expired ones", async () => {
    const user = await createUser({ role: "resident" });
    const [used, spare] = [await addLink(user.id), await addLink(user.id)];
    const expired = await addLink(user.id, -1000);

    expect((await resetPassword(post({ token: expired, password: "new-secret" }))).status).toBe(400);
    expect((await resetPassword(post({ token: used, password: "new-secret" }))).status).toBe(200);
    expect((await resetPassword(post({ token: spare, password: "new-secret" }))).status).toBe(400);
  });
});

describe("asking for a reset link", () => {
  it("never writes the link to the logs when the email fails", async () => {
    const user = await createUser({ role: "resident" });
    const logs = (["log", "info", "warn", "error"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {})
    );
    sendEmailMock.mockResolvedValue({ error: new Error("SMTP down") });

    const res = await forgotPassword(post({ email: user.email }));
    expect(res.status).toBe(200);
    expect(sendEmailMock).toHaveBeenCalledOnce();
    expect(JSON.stringify(logs.map((l) => l.mock.calls))).not.toContain("token=");
  });

  it("answers the same for known and unknown addresses", async () => {
    const user = await createUser({ role: "resident" });
    sendEmailMock.mockResolvedValue({ error: new Error("SMTP down") });

    const known = await forgotPassword(post({ email: user.email }));
    const unknown = await forgotPassword(post({ email: "nobody@test.local" }));
    expect([known.status, await known.json()]).toEqual([unknown.status, await unknown.json()]);
  });

  it("tells signed-in users and admins when the email could not be sent", async () => {
    const admin = await createUser({ role: "admin", hostelId: TEST_HOSTEL_ID });
    await startSession(admin.id);
    const viaAdmin = () => adminCrud(post({ action: "reset_password", email: admin.email }));

    expect((await myPasswordReset()).status).toBe(200);
    expect((await viaAdmin()).status).toBe(200);
    sendEmailMock.mockResolvedValue({ error: new Error("SMTP down") });
    expect((await myPasswordReset()).status).toBe(502);
    expect((await viaAdmin()).status).toBe(502);
  });

  it("refuses the signed-in route without a session", async () => {
    expect((await myPasswordReset()).status).toBe(401);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});
