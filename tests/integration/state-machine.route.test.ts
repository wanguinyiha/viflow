import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { POST as guardPost } from "@/app/api/guard/crud/route";
import { POST as residentPost } from "@/app/api/resident/crud/route";
import { POST as adminPost } from "@/app/api/admin/crud/route";
import { POST as registerPost } from "@/app/api/visitor/register/route";
import { db } from "@/lib/db";
import { invitations, profiles, visits } from "@/lib/db/schema";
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

const { requireUserMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

function post(url: string, body: unknown) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function allow(role: string, userId = "u1") {
  requireUserMock.mockResolvedValue({ ok: true, userId, role, hostelId: TEST_HOSTEL_ID });
}

/** Log rows FK to profiles, so guard tests need a real account. */
let guard: Awaited<ReturnType<typeof createUser>>;
function allowGuard() {
  allow("guard", guard.id);
}

/** A visit backed by a real resident, room, visitor, and invitation. */
async function makeVisit(status: VisitStatus) {
  const { user: resident, room } = await createResidentWithRoom();
  const { visitor } = await createVisitor();
  const invitation = await createInvitation({
    residentId: resident.id,
    roomId: room.id,
    visitorId: visitor.id,
    visitorEmail: visitor.email,
    status: "pending",
  });
  const visit = await createVisit({
    invitationId: invitation.id,
    visitorId: visitor.id,
    residentId: resident.id,
    roomId: room.id,
    status,
    visitCode: `VF-TEST-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
  });
  return { resident, room, visitor, invitation, visit };
}

async function getVisitStatus(id: string) {
  const [row] = await db.select().from(visits).where(eq(visits.id, id)).limit(1);
  return row?.status;
}

async function getInvitationStatus(id: string) {
  const [row] = await db
    .select()
    .from(invitations)
    .where(eq(invitations.id, id))
    .limit(1);
  return row?.status;
}

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
  guard = await createUser({ role: "guard", fullName: "Gate Guard" });
});

describe("guard visit transitions", () => {
  it("rejects checking in a visit that already checked out", async () => {
    const { visit } = await makeVisit("checked_out");
    allowGuard();
    const res = await guardPost(
      post("http://localhost/api/guard/crud", { action: "check_in_visit", visitId: visit.id })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Cannot transition from "checked_out" to "checked_in"',
    });
    expect(await getVisitStatus(visit.id)).toBe("checked_out");
  });

  it("keeps the explicit already-checked-in message", async () => {
    const { visit } = await makeVisit("checked_in");
    allowGuard();
    const res = await guardPost(
      post("http://localhost/api/guard/crud", { action: "check_in_visit", visitId: visit.id })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Visitor is already checked in" });
  });

  it("checks in an authorized visit and stamps checked_in_at", async () => {
    const { visit } = await makeVisit("authorized");
    allowGuard();
    const res = await guardPost(
      post("http://localhost/api/guard/crud", { action: "check_in_visit", visitId: visit.id })
    );
    expect(res.status).toBe(200);
    const [row] = await db.select().from(visits).where(eq(visits.id, visit.id));
    expect(row.status).toBe("checked_in");
    expect(row.checkedInAt).not.toBeNull();
  });

  it("rejects checking out a visit that never checked in", async () => {
    const { visit } = await makeVisit("pending");
    allowGuard();
    const res = await guardPost(
      post("http://localhost/api/guard/crud", { action: "check_out_visit", visitId: visit.id })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Cannot transition from "pending" to "checked_out"',
    });
    expect(await getVisitStatus(visit.id)).toBe("pending");
  });

  it("checks out a checked-in visit", async () => {
    const { visit } = await makeVisit("checked_in");
    allowGuard();
    const res = await guardPost(
      post("http://localhost/api/guard/crud", { action: "check_out_visit", visitId: visit.id })
    );
    expect(res.status).toBe(200);
    expect(await getVisitStatus(visit.id)).toBe("checked_out");
  });

  it("rejects denying a finished visit", async () => {
    const { visit } = await makeVisit("checked_out");
    allowGuard();
    const res = await guardPost(
      post("http://localhost/api/guard/crud", { action: "deny_visit", visitId: visit.id })
    );
    expect(res.status).toBe(409);
    expect(await getVisitStatus(visit.id)).toBe("checked_out");
  });

  it("rejects declining an invitation the resident already cancelled", async () => {
    const { user: resident, room } = await createResidentWithRoom();
    const { visitor } = await createVisitor();
    const inv = await createInvitation({
      residentId: resident.id,
      roomId: room.id,
      visitorId: visitor.id,
      visitorEmail: visitor.email,
      status: "cancelled",
    });
    allowGuard();
    const res = await guardPost(
      post("http://localhost/api/guard/crud", {
        action: "decline_invitation",
        invitationId: inv.id,
      })
    );
    expect(res.status).toBe(409);
    expect(await getInvitationStatus(inv.id)).toBe("cancelled");
  });
});

describe("guard check-in from invitation", () => {
  it("refuses entry on a cancelled invitation", async () => {
    const { user: resident, room } = await createResidentWithRoom();
    const { visitor } = await createVisitor();
    const inv = await createInvitation({
      residentId: resident.id,
      roomId: room.id,
      visitorId: visitor.id,
      visitorEmail: visitor.email,
      status: "cancelled",
    });
    allowGuard();
    const res = await guardPost(
      post("http://localhost/api/guard/crud", {
        action: "check_in_from_invitation",
        invitationId: inv.id,
      })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Cannot enter on an invitation with status "cancelled"',
    });
    const rows = await db.select().from(visits).where(eq(visits.invitationId, inv.id));
    expect(rows).toHaveLength(0);
  });

  it("admits a pending invitation and leaves its status untouched", async () => {
    const { user: resident, room } = await createResidentWithRoom();
    const { visitor } = await createVisitor();
    const inv = await createInvitation({
      residentId: resident.id,
      roomId: room.id,
      visitorId: visitor.id,
      visitorEmail: visitor.email,
      status: "pending",
    });
    allowGuard();
    const res = await guardPost(
      post("http://localhost/api/guard/crud", {
        action: "check_in_from_invitation",
        invitationId: inv.id,
      })
    );
    expect(res.status).toBe(200);
    expect(await getInvitationStatus(inv.id)).toBe("pending");
    const rows = await db.select().from(visits).where(eq(visits.invitationId, inv.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("checked_in");
    expect(rows[0].checkedInAt).not.toBeNull();
  });
});

describe("resident transitions", () => {
  it("rejects cancelling an invitation twice", async () => {
    const { user: resident, room } = await createResidentWithRoom();
    const inv = await createInvitation({
      residentId: resident.id,
      roomId: room.id,
      status: "cancelled",
    });
    allow("resident", resident.id);
    const res = await residentPost(
      post("http://localhost/api/resident/crud", {
        action: "cancel_invitation",
        invitationId: inv.id,
      })
    );
    expect(res.status).toBe(409);
    expect(await getInvitationStatus(inv.id)).toBe("cancelled");
  });

  it("cancels a pending invitation", async () => {
    const { user: resident, room } = await createResidentWithRoom();
    const inv = await createInvitation({
      residentId: resident.id,
      roomId: room.id,
      status: "pending",
    });
    allow("resident", resident.id);
    const res = await residentPost(
      post("http://localhost/api/resident/crud", {
        action: "cancel_invitation",
        invitationId: inv.id,
      })
    );
    expect(res.status).toBe(200);
    expect(await getInvitationStatus(inv.id)).toBe("cancelled");
  });

  it("rejects cancelling a visit that already finished", async () => {
    const { visit } = await makeVisit("checked_out");
    allow("resident", visit.residentId);
    const res = await residentPost(
      post("http://localhost/api/resident/crud", {
        action: "cancel_visit",
        visitId: visit.id,
      })
    );
    expect(res.status).toBe(409);
    expect(await getVisitStatus(visit.id)).toBe("checked_out");
  });

  it("cancels an authorized visit (status moves to denied)", async () => {
    const { visit } = await makeVisit("authorized");
    allow("resident", visit.residentId);
    const res = await residentPost(
      post("http://localhost/api/resident/crud", {
        action: "cancel_visit",
        visitId: visit.id,
      })
    );
    expect(res.status).toBe(200);
    expect(await getVisitStatus(visit.id)).toBe("denied");
  });
});

describe("admin transitions", () => {
  it("rejects denying a visit that already finished", async () => {
    const { visit } = await makeVisit("checked_out");
    allow("admin", "a1");
    const res = await adminPost(
      post("http://localhost/api/admin/crud", { action: "deny_visit", visitId: visit.id })
    );
    expect(res.status).toBe(409);
    expect(await getVisitStatus(visit.id)).toBe("checked_out");
  });

  it("returns 404 when denying an unknown visit", async () => {
    allow("admin", "a1");
    const res = await adminPost(
      post("http://localhost/api/admin/crud", {
        action: "deny_visit",
        visitId: "00000000-0000-4000-8000-000000000000",
      })
    );
    expect(res.status).toBe(404);
  });

  it("returns 404 when cancelling an unknown invitation", async () => {
    allow("admin", "a1");
    const res = await adminPost(
      post("http://localhost/api/admin/crud", {
        action: "cancel_invitation",
        invitationId: "00000000-0000-4000-8000-000000000000",
      })
    );
    expect(res.status).toBe(404);
  });

  it("rejects cancelling an already cancelled invitation", async () => {
    const { user: resident, room } = await createResidentWithRoom();
    const inv = await createInvitation({
      residentId: resident.id,
      roomId: room.id,
      status: "cancelled",
    });
    allow("admin", "a1");
    const res = await adminPost(
      post("http://localhost/api/admin/crud", {
        action: "cancel_invitation",
        invitationId: inv.id,
      })
    );
    expect(res.status).toBe(409);
    expect(await getInvitationStatus(inv.id)).toBe("cancelled");
  });
});

describe("visitor registration transitions", () => {
  it("refuses to accept a cancelled invitation and creates no account", async () => {
    const { user: resident, room } = await createResidentWithRoom();
    const inv = await createInvitation({
      residentId: resident.id,
      roomId: room.id,
      status: "cancelled",
    });
    const res = await registerPost(
      new Request("http://localhost/api/visitor/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "cancelled-invitee@example.com",
          fullName: "Late Guest",
          invitationId: inv.id,
          consent: true,
        }),
      })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Cannot transition from "cancelled" to "accepted"',
    });
    expect(await getInvitationStatus(inv.id)).toBe("cancelled");
    const users = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, "cancelled-invitee@example.com"));
    expect(users).toHaveLength(0);
  });

  it("returns 404 for a broken invitation link", async () => {
    const res = await registerPost(
      new Request("http://localhost/api/visitor/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "broken-link@example.com",
          fullName: "Lost Guest",
          invitationId: "00000000-0000-4000-8000-000000000000",
          consent: true,
        }),
      })
    );
    expect(res.status).toBe(404);
    const users = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, "broken-link@example.com"));
    expect(users).toHaveLength(0);
  });
});
