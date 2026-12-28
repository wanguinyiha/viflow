import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { POST as adminPost } from "@/app/api/admin/crud/route";
import { POST as guardPost } from "@/app/api/guard/crud/route";
import { GET as guardGet } from "@/app/api/guard/data/route";
import { POST as residentPost } from "@/app/api/resident/crud/route";
import { POST as registerPost } from "@/app/api/visitor/register/route";
import type { SnapshotEntry } from "@/lib/access-code";
import { db } from "@/lib/db";
import {
  auditLogs,
  invitations,
  residentProfiles,
  visitLogs,
  visits,
} from "@/lib/db/schema";
import type { VisitStatus } from "@/lib/state-machine";
import {
  createInvitation,
  createResidentWithRoom,
  createUser,
  createVisit,
  createVisitor,
  resetDb,
  TEST_HOSTEL_ID,
} from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const fromNow = (ms: number) => new Date(Date.now() + ms);

function signIn(user: { id: string; role: string }) {
  requireUserMock.mockResolvedValue({
    ok: true,
    userId: user.id,
    role: user.role,
    hostelId: TEST_HOSTEL_ID,
  });
}

function request(body: unknown) {
  return new NextRequest("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const checkIn = (visitId: string) =>
  guardPost(request({ action: "check_in_visit", visitId }));
const checkInInvitation = (invitationId: string) =>
  guardPost(request({ action: "check_in_from_invitation", invitationId }));

let guard: Awaited<ReturnType<typeof createUser>>;
let admin: Awaited<ReturnType<typeof createUser>>;
let host: Awaited<ReturnType<typeof createResidentWithRoom>>;

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
  guard = await createUser({ role: "guard" });
  admin = await createUser({ role: "admin" });
  host = await createResidentWithRoom();
  signIn(guard);
});

async function invite(overrides: Parameters<typeof createInvitation>[0] = {}) {
  const { visitor } = await createVisitor();
  return createInvitation({
    residentId: host.user.id,
    roomId: host.room.id,
    visitorId: visitor.id,
    visitorEmail: visitor.email,
    ...overrides,
  });
}

/** A registered visit: accepted invitation plus a visit row. */
async function visitWith(
  status: VisitStatus = "authorized",
  overrides: Parameters<typeof createInvitation>[0] = {}
) {
  const invitation = await invite({ status: "accepted", ...overrides });
  const visit = await createVisit({
    invitationId: invitation.id,
    visitCode: invitation.visitCode,
    visitorId: invitation.visitorId!,
    residentId: host.user.id,
    roomId: host.room.id,
    status,
  });
  return { invitation, visit };
}

async function visitStatus(id: string) {
  const [row] = await db.select().from(visits).where(eq(visits.id, id));
  return row.status;
}

async function invitationStatus(id: string) {
  const [row] = await db.select().from(invitations).where(eq(invitations.id, id));
  return row.status;
}

async function snapshotCodes() {
  signIn(guard);
  const res = await guardGet(
    new NextRequest("http://localhost/api/guard/data?type=access_snapshot")
  );
  const { snapshot } = await res.json();
  return (snapshot.codes as SnapshotEntry[]).map((c) => c.code);
}

describe("cancelling an invitation", () => {
  const cancel = {
    resident: (invitationId: string) => {
      signIn(host.user);
      return residentPost(request({ action: "cancel_invitation", invitationId }));
    },
    admin: (invitationId: string) => {
      signIn(admin);
      return adminPost(request({ action: "cancel_invitation", invitationId }));
    },
  };

  it.each(["resident", "admin"] as const)(
    "by the %s closes the visit, so the code stops working",
    async (who) => {
      const { invitation, visit } = await visitWith();
      expect(await snapshotCodes()).toContain(visit.visitCode);

      expect((await cancel[who](invitation.id)).status).toBe(200);
      expect(await invitationStatus(invitation.id)).toBe("cancelled");
      expect(await visitStatus(visit.id)).toBe("cancelled");
      expect(await snapshotCodes()).not.toContain(visit.visitCode);
      expect((await checkIn(visit.id)).status).toBe(409);
    }
  );

  it("is refused while the visitor is inside, and changes nothing", async () => {
    const { invitation, visit } = await visitWith("checked_in");
    const res = await cancel.resident(invitation.id);
    expect(res.status).toBe(409);
    expect(await invitationStatus(invitation.id)).toBe("accepted");
    expect(await visitStatus(visit.id)).toBe("checked_in");
  });

  it("refuses a visit left authorized by an invitation cancelled earlier", async () => {
    const { visit } = await visitWith("authorized", { status: "cancelled" });
    expect((await checkIn(visit.id)).status).toBe(409);
    expect(await snapshotCodes()).not.toContain(visit.visitCode);
  });
});

describe("visit dates", () => {
  it.each([
    ["ended yesterday", { visitStart: fromNow(-3 * DAY), visitEnd: fromNow(-DAY) }, 409],
    ["has no end and started two days ago", { visitStart: fromNow(-2 * DAY) }, 409],
    ["starts in 90 days", { visitStart: fromNow(90 * DAY) }, 409],
    ["starts in half an hour", { visitStart: fromNow(HOUR / 2) }, 200],
    ["is running", { visitStart: fromNow(-DAY * 2), visitEnd: fromNow(DAY) }, 200],
  ])("a visit that %s returns the right status at check-in", async (_name, dates, status) => {
    const { visit } = await visitWith("authorized", dates);
    const invitation = await invite(dates);
    expect((await checkIn(visit.id)).status).toBe(status);
    expect((await checkInInvitation(invitation.id)).status).toBe(status);
  });

  it("tells the guard why entry is refused when looking up a code", async () => {
    const { visit } = await visitWith("authorized", { visitStart: fromNow(90 * DAY) });
    const res = await guardGet(
      new NextRequest(`http://localhost/api/guard/data?type=search&code=${visit.visitCode}`)
    );
    expect((await res.json()).data.entry_error).toBe("This visit has not started yet");
  });

  it("cannot register on an expired invitation", async () => {
    const invitation = await invite({ visitStart: fromNow(-2 * DAY), visitorId: null });
    const res = await registerPost(
      request({
        email: "late@test.local",
        fullName: "Late Visitor",
        invitationId: invitation.id,
        consent: true,
      })
    );
    expect(res.status).toBe(409);
    expect(await invitationStatus(invitation.id)).toBe("pending");
  });
});

describe("simultaneous requests", () => {
  it("two guards checking in the same visit: one succeeds, with one log", async () => {
    for (let round = 0; round < 5; round++) {
      const { visit } = await visitWith();
      const responses = await Promise.all([checkIn(visit.id), checkIn(visit.id)]);
      expect(responses.map((r) => r.status).sort()).toEqual([200, 400]);
      const logs = await db.select().from(visitLogs).where(eq(visitLogs.visitId, visit.id));
      expect(logs).toHaveLength(1);
      const audits = await db.select().from(auditLogs).where(eq(auditLogs.entityId, visit.id));
      expect(audits).toHaveLength(1);
      await db.delete(visits).where(eq(visits.id, visit.id));
    }
  });

  it("two guards using the same invitation: one succeeds", async () => {
    const invitation = await invite();
    const responses = await Promise.all([
      checkInInvitation(invitation.id),
      checkInInvitation(invitation.id),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("seven visitors arriving together: only four get in", async () => {
    const rows = [];
    for (let i = 0; i < 7; i++) rows.push(await visitWith());
    const responses = await Promise.all(rows.map((r) => checkIn(r.visit.id)));
    expect(responses.filter((r) => r.status === 200)).toHaveLength(4);
    const inside = await db.select().from(visits).where(eq(visits.status, "checked_in"));
    expect(inside).toHaveLength(4);
  });
});

describe("inviting visitors", () => {
  function inviteFor(visitStart: Date, extra: Record<string, unknown> = {}) {
    signIn(host.user);
    return residentPost(
      request({
        action: "create_invitation",
        visitorEmail: "guest@test.local",
        roomId: host.room.id,
        visitStart: visitStart.toISOString(),
        ...extra,
      })
    );
  }

  it("allows four for the same dates, even when sent together", async () => {
    const start = fromNow(DAY);
    const responses = await Promise.all(Array.from({ length: 7 }, () => inviteFor(start)));
    expect(responses.filter((r) => r.status === 201)).toHaveLength(4);
    expect(responses.filter((r) => r.status === 400)).toHaveLength(3);
    // Other dates are unaffected.
    expect((await inviteFor(fromNow(10 * DAY))).status).toBe(201);
  });

  it("frees the slots of no-shows and cancelled invitations", async () => {
    for (let i = 0; i < 4; i++) await visitWith("authorized", { visitStart: fromNow(-3 * DAY) });
    for (let i = 0; i < 4; i++) await invite({ status: "cancelled" });
    expect((await inviteFor(new Date())).status).toBe(201);
  });

  it("counts a visitor who overstayed", async () => {
    for (let i = 0; i < 4; i++) await visitWith("checked_in", { visitStart: fromNow(-3 * DAY) });
    expect((await inviteFor(fromNow(-HOUR))).status).toBe(400);
  });

  it("requires an active resident", async () => {
    await db
      .update(residentProfiles)
      .set({ status: "pending_verification" })
      .where(eq(residentProfiles.userId, host.user.id));
    expect((await inviteFor(fromNow(DAY))).status).toBe(403);
  });

  it("rejects dates that make no sense", async () => {
    const responses = [
      await inviteFor(fromNow(-5 * DAY)),
      await inviteFor(fromNow(DAY), { visitEnd: new Date().toISOString() }),
      await inviteFor(fromNow(DAY), { visitStart: "not a date" }),
    ];
    expect(responses.map((r) => r.status)).toEqual([400, 400, 400]);
    expect(await db.select().from(invitations)).toHaveLength(0);
  });
});
