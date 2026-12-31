// @vitest-environment node
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import type { RedirectError } from "next/dist/client/components/redirect-error";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { passwordVersion } from "@/lib/password-version";
import type { UserRole } from "@/lib/types";
import { createUser, resetDb } from "../helpers/db";

/**
 * Who may call what, for every API route and every role. The table is compared
 * with the files on disk, so a new route fails here until someone decides who
 * may use it.
 */
type Access = "public" | "signed in" | UserRole[];

const ACCESS: Record<string, Access> = {
  "POST admin/crud": ["admin", "guard"],
  "GET admin/data": ["admin"],
  "GET admin/deliveries": ["admin"],
  "POST admin/provision": ["admin"],
  "GET admin/residency-requests": ["admin"],
  "POST admin/residency-requests": ["admin"],
  "GET admin/inside": ["admin"],
  "POST admin/rooms/import": ["admin"],
  "GET admin/settings": ["admin"],
  "PATCH admin/settings": ["admin"],
  "GET admin/watchlist": ["admin"],
  "POST admin/watchlist": ["admin"],
  "DELETE admin/watchlist": ["admin"],
  "GET auth/[...nextauth]": "public",
  "POST auth/[...nextauth]": "public",
  "POST auth/forgot-password": "public",
  "POST auth/register": "public",
  "POST auth/reset-password": "public",
  "POST email/invitation": ["admin", "resident"],
  "POST guard/crud": ["admin", "guard"],
  "GET guard/data": ["admin", "guard"],
  "GET guard/deliveries": ["admin", "guard"],
  "POST guard/deliveries": ["admin", "guard"],
  "POST guard/offline-actions": ["admin", "guard"],
  "GET health": "public",
  "GET me": "signed in",
  "PATCH me": "signed in",
  "GET me/consent": "signed in",
  "POST me/consent": "signed in",
  "POST me/email-confirmation": "signed in",
  "PUT me/email-confirmation": "signed in",
  "POST me/password-reset": "signed in",
  "GET notifications": "signed in",
  "POST notifications": ["admin", "guard", "resident"],
  "PATCH notifications": "signed in",
  "GET public/invitation": "public",
  "POST resident/crud": ["resident"],
  "GET resident/data": ["resident"],
  "POST resident/residency-request": ["resident"],
  "POST seed": ["admin"],
  "GET uploads/[...path]": "signed in",
  "GET visitor/data": ["visitor"],
  "POST visitor/register": "public",
};

const ROLES: UserRole[] = ["admin", "guard", "resident", "visitor"];
const REFUSED = "Insufficient permissions";
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

type Handler = (request: Request, context: unknown) => Promise<Response>;
const files = import.meta.glob<Record<string, Handler>>("/app/api/**/route.ts");

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("@/auth", () => ({ auth: authMock, handlers: { GET: vi.fn(), POST: vi.fn() } }));
// Would replace the whole database with demo data.
vi.mock("@/lib/seed", () => ({ seedDemo: async () => [] }));
vi.mock("@/lib/email", () => ({
  sendPasswordResetEmail: async () => ({ error: null }),
  sendConfirmationEmail: async () => ({ error: null }),
}));

async function signIn(role: UserRole, overrides: Parameters<typeof createUser>[0] = {}) {
  const user = await createUser({ role, emailVerifiedAt: new Date(), ...overrides });
  authMock.mockResolvedValue({ user: { id: user.id, passwordVersion: passwordVersion(null) } });
}

/** The status an empty request gets; who is asking is always checked first. */
async function call(entry: string) {
  const [method, path] = entry.split(" ");
  const handlers = await files[`/app/api/${path}/route.ts`]();
  const request = new NextRequest(`http://localhost/api/${path}`, {
    method,
    ...(method === "GET" ? {} : { body: "{}", headers: { "content-type": "application/json" } }),
  });
  const response = await handlers[method](request, {
    params: Promise.resolve({ path: ["ids", "none.jpg"] }),
  });
  return { status: response.status, body: await response.text() };
}

const guarded = Object.entries(ACCESS).filter(([, access]) => access !== "public");

beforeEach(async () => {
  await resetDb();
  authMock.mockReset().mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

it("lists every API route there is", async () => {
  const found = [];
  for (const [file, load] of Object.entries(files)) {
    const path = file.replace("/app/api/", "").replace("/route.ts", "");
    const handlers = await load();
    found.push(...METHODS.filter((m) => m in handlers).map((m) => `${m} ${path}`));
  }
  expect(found.sort()).toEqual(Object.keys(ACCESS).sort());
});

describe.each(guarded)("%s", (entry, access) => {
  const allowed = access === "signed in" ? ROLES : (access as UserRole[]);

  it("needs a login, and an account that is still in use", async () => {
    expect((await call(entry)).status).toBe(401);
    await signIn(allowed[0], { deactivatedAt: new Date() });
    expect((await call(entry)).status).toBe(401);
  });

  it.each(ROLES)("answers a %s only when allowed", async (role) => {
    await signIn(role);
    const { status, body } = await call(entry);
    if (allowed.includes(role)) {
      expect(status).not.toBe(401);
      // Guards may do some things here, but not "nothing in particular".
      if (entry !== "POST admin/crud" || role !== "guard") expect(body).not.toContain(REFUSED);
    } else {
      expect([status, body]).toEqual([403, JSON.stringify({ error: REFUSED })]);
    }
  });
});

it("an unconfirmed email address opens only the account's own settings", async () => {
  for (const name of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"]) vi.stubEnv(name, "test");
  const open: string[] = [];
  for (const [entry, access] of guarded) {
    await signIn(access === "signed in" ? "resident" : (access as UserRole[])[0], {
      emailVerifiedAt: null,
    });
    if ((await call(entry)).status !== 403) open.push(entry);
  }
  expect(open).toEqual([
    "GET me",
    "PATCH me",
    "GET me/consent",
    "POST me/consent",
    "POST me/email-confirmation",
    "PUT me/email-confirmation",
  ]);
});

describe("dashboard pages", () => {
  type Layout = (props: { children: React.ReactNode }) => Promise<React.ReactNode>;
  /** Where the area's layout sends this person, or null if the page opens. */
  const visit = async (area: UserRole) => {
    const { default: layout } = (await import(`@/app/dashboard/${area}/layout.tsx`)) as { default: Layout };
    try {
      await layout({ children: null });
      return null;
    } catch (error) {
      return getURLFromRedirectError(error as RedirectError);
    }
  };

  it.each(ROLES)("a %s opens only their own", async (role) => {
    await signIn(role);
    for (const area of ROLES) {
      expect(await visit(area)).toBe(area === role ? null : `/dashboard/${role}`);
    }
  });

  it("send someone who is not logged in to the login page", async () => {
    for (const area of ROLES) expect(await visit(area)).toBe("/login");
  });
});
