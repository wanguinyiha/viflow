import { describe, it, expect, vi, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { POST } from "@/app/api/visitor/register/route";
import { db } from "@/lib/db";
import {
  invitations,
  notifications,
  profiles,
  vehicles,
  visitorProfiles,
  visits,
} from "@/lib/db/schema";
import {
  createInvitation,
  createResidentWithRoom,
  createVisitor,
  resetDb,
} from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));

function signIn(userId: string) {
  requireUserMock.mockResolvedValue({ ok: true, userId, role: "visitor", hostelId: null });
}

function post(body: unknown) {
  return new Request("http://localhost/api/visitor/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    // Consent is covered by visitor-register.test.ts; keep these tests focused
    body: JSON.stringify({ consent: true, ...(body as object) }),
  });
}

/** The route fires the resident notification without awaiting it — poll briefly. */
async function waitForNotification(userId: string, title: string, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [row] = await db
      .select()
      .from(notifications)
      .where(
        and(eq(notifications.userId, userId), eq(notifications.title, title))
      )
      .limit(1);
    if (row) return row;
    if (Date.now() > deadline) {
      throw new Error(`notification "${title}" for ${userId} not created in time`);
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

beforeEach(async () => {
  requireUserMock.mockResolvedValue({ ok: false });
  await resetDb();
});

describe("POST /api/visitor/register", () => {
  it("rejects a request missing email or fullName with 400", async () => {
    const res = await POST(post({ email: "", fullName: "" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Email and full name are required",
    });
  });

  it("creates a new visitor and returns success", async () => {
    const res = await POST(
      post({
        email: "jane@example.com",
        fullName: "Jane Doe",
        phone: "0712345678",
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.invitationId).toBeUndefined();

    const visitorRows = await db
      .select()
      .from(visitorProfiles)
      .where(eq(visitorProfiles.email, "jane@example.com"));
    expect(visitorRows).toHaveLength(1);
    expect(visitorRows[0].id).toBe(body.visitorProfileId);
    expect(visitorRows[0]).toMatchObject({
      fullName: "Jane Doe",
      phone: "0712345678",
    });

    const profileRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, "jane@example.com"));
    expect(profileRows).toHaveLength(1);
    expect(profileRows[0].role).toBe("visitor");
    expect(visitorRows[0].userId).toBe(profileRows[0].id);
  });

  it("lets a signed-in visitor update their existing profile", async () => {
    const { visitor } = await createVisitor();
    signIn(visitor.userId);
    const res = await POST(
      post({
        email: visitor.email,
        fullName: "Jane Doe Updated",
        idNumber: "12345678",
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.visitorProfileId).toBe(visitor.id);

    const visitorRows = await db
      .select()
      .from(visitorProfiles)
      .where(eq(visitorProfiles.email, visitor.email));
    expect(visitorRows).toHaveLength(1);
    expect(visitorRows[0]).toMatchObject({
      fullName: "Jane Doe Updated",
      idNumber: "12345678",
    });

    const profileRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, visitor.email));
    expect(profileRows).toHaveLength(1);
    expect(profileRows[0].id).toBe(visitor.userId);
  });

  it("does not add a vehicle when the plate is N/A", async () => {
    const res = await POST(
      post({
        email: "jane@example.com",
        fullName: "Jane Doe",
        vehiclePlate: "N/A",
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    const naVehicles = await db
      .select()
      .from(vehicles)
      .where(eq(vehicles.visitorId, body.visitorProfileId));
    expect(naVehicles).toHaveLength(0);

    // A real plate does create a row, so the N/A assertion is not vacuous
    const [{ userId }] = await db
      .select({ userId: visitorProfiles.userId })
      .from(visitorProfiles)
      .where(eq(visitorProfiles.id, body.visitorProfileId));
    signIn(userId);
    const res2 = await POST(
      post({
        email: "jane@example.com",
        fullName: "Jane Doe",
        vehiclePlate: "KAA123X",
      })
    );
    expect(res2.status).toBe(200);
    const body2 = await res2.json();
    const realVehicles = await db
      .select()
      .from(vehicles)
      .where(eq(vehicles.visitorId, body2.visitorProfileId));
    expect(realVehicles).toHaveLength(1);
    expect(realVehicles[0].registrationNumber).toBe("KAA123X");
  });

  it("accepts the invitation and creates an authorized visit when invitationId is given", async () => {
    const { user: resident, room } = await createResidentWithRoom();
    const { visitor } = await createVisitor();
    const inv = await createInvitation({
      residentId: resident.id,
      roomId: room.id,
      visitorId: visitor.id,
      visitorEmail: visitor.email,
      status: "pending",
    });

    const res = await POST(
      post({
        email: visitor.email,
        fullName: "Jane Doe",
        invitationId: inv.id,
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.invitationId).toBe(inv.id);

    const [invitationRow] = await db
      .select()
      .from(invitations)
      .where(eq(invitations.id, inv.id));
    expect(invitationRow).toMatchObject({
      status: "accepted",
      visitorId: visitor.id,
      // Not signed in, so the name already on the account is kept.
      visitorName: visitor.fullName,
    });

    const visitRows = await db
      .select()
      .from(visits)
      .where(eq(visits.invitationId, inv.id));
    expect(visitRows).toHaveLength(1);
    expect(visitRows[0]).toMatchObject({
      invitationId: inv.id,
      visitCode: inv.visitCode,
      visitorId: visitor.id,
      residentId: resident.id,
      roomId: room.id,
      status: "authorized",
    });

    const notification = await waitForNotification(
      resident.id,
      "Invitation Accepted"
    );
    expect(notification).toMatchObject({
      kind: "notification",
      entityType: "invitation",
      entityId: inv.id,
      link: `/dashboard/resident/invitations/${inv.id}`,
    });
  });
});
