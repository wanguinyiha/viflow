// @vitest-environment node
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { POST as adminCrud } from "@/app/api/admin/crud/route";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { POST as residentCrud } from "@/app/api/resident/crud/route";
import { db } from "@/lib/db";
import {
  invitations,
  notifications,
  profiles,
  residentProfiles,
  rooms,
  visits,
} from "@/lib/db/schema";
import {
  createInvitation,
  createResidentWithRoom,
  createUser,
  createVisit,
  createVisitor,
  resetDb,
} from "../helpers/db";

const { authMock, sendEmailMock, config } = vi.hoisted(() => ({
  authMock: vi.fn(),
  sendEmailMock: vi.fn(),
  config: {} as { authorize?: (c: unknown) => Promise<unknown> },
}));
vi.mock("next-auth", () => ({
  default: () => ({ handlers: {}, auth: authMock, signIn: vi.fn(), signOut: vi.fn() }),
  CredentialsSignin: class extends Error {},
}));
vi.mock("next-auth/providers/credentials", () => ({
  default: (options: { authorize: (c: unknown) => Promise<unknown> }) => {
    config.authorize = options.authorize;
    return options;
  },
}));
vi.mock("@/lib/email", () => ({ sendPasswordResetEmail: sendEmailMock }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));

const { getSessionUser } = await import("@/lib/session");

function request(body: unknown) {
  return new NextRequest("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function signIn(user: { id: string; role: string }) {
  authMock.mockResolvedValue({ user: { id: user.id, role: user.role, passwordVersion: 0 } });
}

let admin: Awaited<ReturnType<typeof createUser>>;
const asAdmin = (body: unknown) => {
  signIn(admin);
  return adminCrud(request(body));
};

beforeEach(async () => {
  authMock.mockReset();
  sendEmailMock.mockReset().mockResolvedValue({ error: null });
  await resetDb();
  admin = await createUser({ role: "admin" });
});

/** A resident with one planned, one waiting, one inside and one finished visitor. */
async function busyResident() {
  const { user, room, residentProfile } = await createResidentWithRoom();
  const { user: guest, visitor } = await createVisitor();
  const base = { residentId: user.id, roomId: room.id };
  const add = async (status: "authorized" | "checked_in" | "checked_out") => {
    const invitation = await createInvitation({
      ...base,
      visitorId: visitor.id,
      status: "accepted",
    });
    return createVisit({ ...base, visitorId: visitor.id, invitationId: invitation.id, status });
  };
  const waiting = await createInvitation(base);
  const planned = await add("authorized");
  const inside = await add("checked_in");
  const finished = await add("checked_out");
  return { user, room, residentProfile, guest, waiting, planned, inside, finished };
}

async function statusOf(visitId: string) {
  const [row] = await db.select().from(visits).where(eq(visits.id, visitId));
  return row.status;
}
async function invitationStatus(id: string) {
  const [row] = await db.select().from(invitations).where(eq(invitations.id, id));
  return row.status;
}

describe("deactivating a user", () => {
  it("ends their session and blocks login and reset links until reactivated", async () => {
    const guard = await createUser({
      role: "guard",
      passwordHash: await bcrypt.hash("secret123", 4),
    });
    const login = () => config.authorize!({ email: guard.email, password: "secret123" });
    const hasSession = async () => {
      signIn(guard);
      return !!(await getSessionUser());
    };
    expect([!!(await login()), await hasSession()]).toEqual([true, true]);

    expect((await asAdmin({ action: "deactivate_user", userId: guard.id })).status).toBe(200);
    expect([!!(await login()), await hasSession()]).toEqual([false, false]);
    expect((await forgotPassword(request({ email: guard.email }))).status).toBe(200);
    expect(sendEmailMock).not.toHaveBeenCalled();

    expect((await asAdmin({ action: "reactivate_user", userId: guard.id })).status).toBe(200);
    expect([!!(await login()), await hasSession()]).toEqual([true, true]);
    expect((await getSessionUser())?.role).toBe("guard");
  });

  it("cancels a resident's planned visits, frees the room, and reports who is inside", async () => {
    const r = await busyResident();
    const res = await asAdmin({ action: "deactivate_user", userId: r.user.id });
    expect(await res.json()).toEqual({
      success: true,
      cancelled_invitations: 2,
      visitors_inside: 1,
    });

    expect(await invitationStatus(r.waiting.id)).toBe("cancelled");
    expect(await statusOf(r.planned.id)).toBe("cancelled");
    expect(await statusOf(r.inside.id)).toBe("checked_in");
    expect(await statusOf(r.finished.id)).toBe("checked_out");
    expect(await db.select().from(residentProfiles)).toHaveLength(0);
    const [room] = await db.select().from(rooms);
    expect(room.isOccupied).toBe(false);
    const sent = await db.select().from(notifications);
    expect(sent.map((n) => n.userId)).toEqual([r.guest.id]);
  });

  it.each(["unassign_room", "update_resident_status"])(
    "%s cancels planned visits too",
    async (action) => {
      const r = await busyResident();
      const res = await asAdmin({
        action,
        residentProfileId: r.residentProfile.id,
        status: "inactive",
      });
      expect(res.status).toBe(200);
      expect(await statusOf(r.planned.id)).toBe("cancelled");
      expect(await statusOf(r.inside.id)).toBe("checked_in");
    }
  );

  it("leaves no usable invitation when the resident invites at the same moment", async () => {
    const { user, room } = await createResidentWithRoom();
    // Each request sees its own user, whichever runs first.
    authMock
      .mockResolvedValueOnce({ user: { id: user.id, role: "resident", passwordVersion: 0 } })
      .mockResolvedValue({ user: { id: admin.id, role: "admin", passwordVersion: 0 } });
    const invite = residentCrud(
      request({
        action: "create_invitation",
        visitorEmail: "friend@test.local",
        roomId: room.id,
        visitStart: "2030-01-01",
      })
    );
    const remove = adminCrud(request({ action: "deactivate_user", userId: user.id }));
    const [, removed] = await Promise.all([invite, remove]);

    expect(removed.status).toBe(200);
    const rows = await db.select().from(invitations);
    expect(rows.every((row) => row.status === "cancelled")).toBe(true);
    const [profile] = await db.select().from(profiles).where(eq(profiles.id, user.id));
    expect(profile.deactivatedAt).toBeTruthy();
  });
});
