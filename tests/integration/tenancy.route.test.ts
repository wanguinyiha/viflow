import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { GET as adminDataGet } from "@/app/api/admin/data/route";
import { POST as adminPost } from "@/app/api/admin/crud/route";
import { POST as guardPost } from "@/app/api/guard/crud/route";
import { GET as guardDataGet } from "@/app/api/guard/data/route";
import { POST as residentPost } from "@/app/api/resident/crud/route";
import { POST as provisionPost } from "@/app/api/admin/provision/route";
import { db } from "@/lib/db";
import {
  hostels,
  invitations,
  profiles,
  residentProfiles,
  rooms,
  visits,
} from "@/lib/db/schema";
import type { VisitStatus } from "@/lib/state-machine";
import {
  createInvitation,
  createUser,
  createVisit,
  createVisitor,
  resetDb,
} from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

function allow(role: string, userId = "u1", hostelId: string | null = null) {
  requireUserMock.mockResolvedValue({ ok: true, userId, role, hostelId });
}

function post(url: string, body: unknown) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function makeHostel(slug: string) {
  const [row] = await db
    .insert(hostels)
    .values({ name: `Hostel ${slug}`, slug })
    .returning();
  return row;
}

let seq = 0;
async function makeVisitIn(
  hostelId: string | null,
  status: VisitStatus = "checked_in"
) {
  seq += 1;
  const [room] = await db
    .insert(rooms)
    .values({
      roomNumber: `T-${seq}`,
      block: "T",
      floor: 1,
      hostelId,
    })
    .returning();
  const resident = await createUser({ role: "resident", hostelId });
  await db
    .insert(residentProfiles)
    .values({ userId: resident.id, roomId: room.id, status: "active" });
  const { visitor } = await createVisitor();
  const invitation = await createInvitation({
    residentId: resident.id,
    roomId: room.id,
    visitorId: visitor.id,
    visitorEmail: visitor.email,
    status: "pending",
    hostelId,
  });
  const visit = await createVisit({
    invitationId: invitation.id,
    visitorId: visitor.id,
    residentId: resident.id,
    roomId: room.id,
    status,
    hostelId,
    visitCode: `VF-T${seq}${seq}${seq}`,
  });
  return { resident, room, visitor, invitation, visit };
}

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
});

describe("hostel-scoped reads", () => {
  it("counts stats for the actor's hostel plus legacy NULL rows only", async () => {
    const hostelA = await makeHostel("hostel-a");
    const hostelB = await makeHostel("hostel-b");
    await makeVisitIn(hostelA.id, "checked_in");
    await makeVisitIn(hostelB.id, "checked_in");
    await makeVisitIn(null, "checked_in");

    const adminA = await createUser({ role: "admin", hostelId: hostelA.id });
    allow("admin", adminA.id, hostelA.id);
    const res = await adminDataGet(
      new Request("http://localhost/api/admin/data?type=stats")
    );
    expect(res.status).toBe(200);
    const stats = await res.json();
    expect(stats.activeVisits).toBe(2); // hostel A + legacy, not hostel B
    expect(stats.totalRooms).toBe(2); // one room per hostel + ... see below
  });

  it("lists only the actor's hostel visits (plus NULL-hostel legacy rows)", async () => {
    const hostelA = await makeHostel("hostel-a");
    const hostelB = await makeHostel("hostel-b");
    const a = await makeVisitIn(hostelA.id, "checked_in");
    const b = await makeVisitIn(hostelB.id, "checked_in");
    const legacy = await makeVisitIn(null, "checked_in");

    const adminA = await createUser({ role: "admin", hostelId: hostelA.id });
    allow("admin", adminA.id, hostelA.id);
    const res = await adminDataGet(
      new Request("http://localhost/api/admin/data?type=visits")
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    const ids = new Set<string>(body.visits.map((v: { id: string }) => v.id));
    expect(ids.has(a.visit.id)).toBe(true);
    expect(ids.has(legacy.visit.id)).toBe(true);
    expect(ids.has(b.visit.id)).toBe(false);
    expect(body.total).toBe(2);
  });

  it("an unscoped admin still sees every hostel", async () => {
    const hostelA = await makeHostel("hostel-a");
    const hostelB = await makeHostel("hostel-b");
    await makeVisitIn(hostelA.id, "checked_in");
    await makeVisitIn(hostelB.id, "checked_in");

    const superAdmin = await createUser({ role: "admin", hostelId: null });
    allow("admin", superAdmin.id, null);
    const res = await adminDataGet(
      new Request("http://localhost/api/admin/data?type=visits")
    );
    const body = await res.json();
    expect(body.total).toBe(2);
  });

  it("scopes guard active visits to the guard's hostel", async () => {
    const hostelA = await makeHostel("hostel-a");
    const hostelB = await makeHostel("hostel-b");
    await makeVisitIn(hostelA.id, "checked_in");
    await makeVisitIn(hostelB.id, "checked_in");

    const guardA = await createUser({ role: "guard", hostelId: hostelA.id });
    allow("guard", guardA.id, hostelA.id);
    const res = await guardDataGet(
      new NextRequest("http://localhost/api/guard/data?type=active")
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].hostel_id).toBe(hostelA.id);
  });

  it("hides another hostel's visit code from the guard lookup", async () => {
    const hostelA = await makeHostel("hostel-a");
    const hostelB = await makeHostel("hostel-b");
    const b = await makeVisitIn(hostelB.id, "checked_in");

    const guardA = await createUser({ role: "guard", hostelId: hostelA.id });
    allow("guard", guardA.id, hostelA.id);
    const res = await guardDataGet(
      new NextRequest(
        `http://localhost/api/guard/data?type=search&code=${b.visit.visitCode}`
      )
    );
    const body = await res.json();
    expect(body.data).toBeNull();
  });
});

describe("cross-hostel mutations are hidden with 404", () => {
  it("admin cannot deny another hostel's visit", async () => {
    const hostelA = await makeHostel("hostel-a");
    const hostelB = await makeHostel("hostel-b");
    const b = await makeVisitIn(hostelB.id, "authorized");

    const adminA = await createUser({ role: "admin", hostelId: hostelA.id });
    allow("admin", adminA.id, hostelA.id);
    const res = await adminPost(
      post("http://localhost/api/admin/crud", {
        action: "deny_visit",
        visitId: b.visit.id,
      })
    );
    expect(res.status).toBe(404);
    const [row] = await db
      .select()
      .from(visits)
      .where(eq(visits.id, b.visit.id));
    expect(row.status).toBe("authorized");
  });

  it("admin cannot cancel another hostel's invitation", async () => {
    const hostelA = await makeHostel("hostel-a");
    const hostelB = await makeHostel("hostel-b");
    const b = await makeVisitIn(hostelB.id, "authorized");

    const adminA = await createUser({ role: "admin", hostelId: hostelA.id });
    allow("admin", adminA.id, hostelA.id);
    const res = await adminPost(
      post("http://localhost/api/admin/crud", {
        action: "cancel_invitation",
        invitationId: b.invitation.id,
      })
    );
    expect(res.status).toBe(404);
    const [row] = await db
      .select()
      .from(invitations)
      .where(eq(invitations.id, b.invitation.id));
    expect(row.status).toBe("pending");
  });

  it("guard cannot check in another hostel's visit", async () => {
    const hostelA = await makeHostel("hostel-a");
    const hostelB = await makeHostel("hostel-b");
    const b = await makeVisitIn(hostelB.id, "authorized");

    const guardA = await createUser({ role: "guard", hostelId: hostelA.id });
    allow("guard", guardA.id, hostelA.id);
    const res = await guardPost(
      post("http://localhost/api/guard/crud", {
        action: "check_in_visit",
        visitId: b.visit.id,
      })
    );
    expect(res.status).toBe(404);
    const [row] = await db.select().from(visits).where(eq(visits.id, b.visit.id));
    expect(row.status).toBe("authorized");
  });

  it("guard of the right hostel can still check in", async () => {
    const hostelB = await makeHostel("hostel-b");
    const b = await makeVisitIn(hostelB.id, "authorized");

    const guardB = await createUser({ role: "guard", hostelId: hostelB.id });
    allow("guard", guardB.id, hostelB.id);
    const res = await guardPost(
      post("http://localhost/api/guard/crud", {
        action: "check_in_visit",
        visitId: b.visit.id,
      })
    );
    expect(res.status).toBe(200);
    const [row] = await db.select().from(visits).where(eq(visits.id, b.visit.id));
    expect(row.status).toBe("checked_in");
  });
});

describe("creates are tagged with the actor's hostel", () => {
  it("admin-created users inherit the admin's hostel", async () => {
    const hostelA = await makeHostel("hostel-a");
    const adminA = await createUser({ role: "admin", hostelId: hostelA.id });
    allow("admin", adminA.id, hostelA.id);

    const res = await adminPost(
      post("http://localhost/api/admin/crud", {
        action: "create_user",
        email: "new-guard@example.com",
        password: "secret123",
        fullName: "New Guard",
        role: "guard",
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    const [row] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, body.user.id));
    expect(row.hostelId).toBe(hostelA.id);
  });

  it("provisioned staff inherit the admin's hostel", async () => {
    const hostelA = await makeHostel("hostel-a");
    const adminA = await createUser({ role: "admin", hostelId: hostelA.id });
    allow("admin", adminA.id, hostelA.id);

    const res = await provisionPost(
      new Request("http://localhost/api/admin/provision", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "provisioned@example.com",
          password: "secret123",
          fullName: "Provisioned Guard",
          role: "guard",
        }),
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    const [row] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, body.user.id));
    expect(row.hostelId).toBe(hostelA.id);
  });

  it("new rooms inherit the admin's hostel", async () => {
    const hostelA = await makeHostel("hostel-a");
    const adminA = await createUser({ role: "admin", hostelId: hostelA.id });
    allow("admin", adminA.id, hostelA.id);

    const res = await adminPost(
      post("http://localhost/api/admin/crud", {
        action: "create_room",
        roomNumber: "C-01",
        block: "C",
        floor: 1,
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.room.hostel_id).toBe(hostelA.id);
  });

  it("resident invitations inherit the room's hostel", async () => {
    const hostelA = await makeHostel("hostel-a");
    const [room] = await db
      .insert(rooms)
      .values({ roomNumber: "A-99", block: "A", floor: 1, hostelId: hostelA.id })
      .returning();
    const resident = await createUser({ role: "resident", hostelId: hostelA.id });
    await db
      .insert(residentProfiles)
      .values({ userId: resident.id, roomId: room.id, status: "active" });
    const { visitor } = await createVisitor();

    allow("resident", resident.id, hostelA.id);
    const res = await residentPost(
      post("http://localhost/api/resident/crud", {
        action: "create_invitation",
        visitorEmail: visitor.email,
        roomId: room.id,
        visitStart: "2030-01-01T10:00:00Z",
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.invitation.hostel_id).toBe(hostelA.id);
  });

  it("guard check-in-from-invitation carries the invitation's hostel onto the visit", async () => {
    const hostelA = await makeHostel("hostel-a");
    const a = await makeVisitIn(hostelA.id, "authorized");
    // Reuse the visit's invitation: clear its visit first is unnecessary —
    // invitations are unique per visit, so build a fresh invitation instead.
    const invitation = await createInvitation({
      residentId: a.resident.id,
      roomId: a.room.id,
      visitorId: a.visitor.id,
      visitorEmail: a.visitor.email,
      status: "pending",
      hostelId: hostelA.id,
    });

    const guardA = await createUser({ role: "guard", hostelId: hostelA.id });
    allow("guard", guardA.id, hostelA.id);
    const res = await guardPost(
      post("http://localhost/api/guard/crud", {
        action: "check_in_from_invitation",
        invitationId: invitation.id,
      })
    );
    expect(res.status).toBe(200);
    const rows = await db
      .select()
      .from(visits)
      .where(eq(visits.invitationId, invitation.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].hostelId).toBe(hostelA.id);
  });
});
