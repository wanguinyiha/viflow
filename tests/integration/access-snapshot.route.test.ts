// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { GET as guardDataGet } from "@/app/api/guard/data/route";
import { GET as accessKeyGet } from "@/app/api/public/access-key/route";
import { verifySnapshot, type SnapshotEntry } from "@/lib/access-code";
import { db } from "@/lib/db";
import { invitations, residentProfiles } from "@/lib/db/schema";
import {
  createInvitation,
  createRoom,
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

function allow(role: string, userId = "u1") {
  requireUserMock.mockResolvedValue({ ok: true, userId, role, hostelId: TEST_HOSTEL_ID });
}

function deny(status: number, error: string) {
  requireUserMock.mockResolvedValue({
    ok: false,
    response: Response.json({ error }, { status }),
  });
}

function get(url: string) {
  return new NextRequest(`http://localhost${url}`);
}

async function assignRoom(residentId: string, roomId: string) {
  await db
    .insert(residentProfiles)
    .values({ userId: residentId, roomId, status: "active" });
}

async function makeVisit(code = "VF-SNAP1", status: "pending" | "authorized" | "checked_in" | "checked_out" = "authorized") {
  const room = await createRoom();
  const resident = await createUser({ role: "resident", fullName: "Res Snap" });
  await assignRoom(resident.id, room.id);
  const { visitor } = await createVisitor({ fullName: "Snapshot Vis" });
  const invitation = await createInvitation({
    residentId: resident.id,
    roomId: room.id,
    visitorId: visitor.id,
    visitorEmail: visitor.email,
    status: "accepted",
    visitStart: new Date(Date.now() - 3600000),
    visitEnd: new Date(Date.now() + 86400000),
    visitCode: code,
  });
  const visit = await createVisit({
    invitationId: invitation.id,
    visitorId: visitor.id,
    residentId: resident.id,
    roomId: room.id,
    status,
    visitCode: code,
  });
  return { visit, invitation, room, resident, visitor };
}

async function makePendingInvitation(code = "VF-PEND1") {
  const room = await createRoom();
  const resident = await createUser({ role: "resident", fullName: "Res Snap" });
  await assignRoom(resident.id, room.id);
  const invitation = await createInvitation({
    residentId: resident.id,
    roomId: room.id,
    visitorEmail: "pending@test.local",
    visitorName: "Pend Vis",
    status: "pending",
    visitStart: new Date(Date.now() + 3600000),
    visitEnd: new Date(Date.now() + 172800000),
    visitCode: code,
  });
  return { invitation, room };
}

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
});

describe("GET /api/public/access-key", () => {
  it("returns the configured public verification key", async () => {
    const res = await accessKeyGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.public_key).toBe(process.env.ACCESS_CODE_PUBLIC_KEY);
  });
});

describe("GET /api/guard/data?type=access_snapshot", () => {
  it("denies non-guard callers", async () => {
    deny(403, "Insufficient permissions");
    const res = await guardDataGet(get("/api/guard/data?type=access_snapshot"));
    expect(res.status).toBe(403);
  });

  it("returns a snapshot whose signature verifies with the public key", async () => {
    allow("guard");
    await makeVisit();

    const res = await guardDataGet(get("/api/guard/data?type=access_snapshot"));
    expect(res.status).toBe(200);
    const body = await res.json();

    const verified = await verifySnapshot(
      process.env.ACCESS_CODE_PUBLIC_KEY!,
      body.snapshot
    );
    expect(verified.ok).toBe(true);
    expect(body.snapshot.issued_at).toBeGreaterThan(0);
  });

  it("includes an authorized visit with visitor, resident, and room details", async () => {
    allow("guard");
    const { room } = await makeVisit("VF-VISIT1", "authorized");

    const res = await guardDataGet(get("/api/guard/data?type=access_snapshot"));
    const body = await res.json();
    const entry = (body.snapshot.codes as SnapshotEntry[]).find(
      (c) => c.code === "VF-VISIT1"
    );

    expect(entry).toBeDefined();
    expect(entry).toMatchObject({
      kind: "visit",
      status: "authorized",
      name: "Snapshot Vis",
      resident: "Res Snap",
      room: room.roomNumber,
      block: room.block,
    });
    expect(entry!.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  it("excludes checked-out visits", async () => {
    allow("guard");
    await makeVisit("VF-OUT1", "checked_out");

    const res = await guardDataGet(get("/api/guard/data?type=access_snapshot"));
    const body = await res.json();
    const codes = (body.snapshot.codes as SnapshotEntry[]).map((c) => c.code);
    expect(codes).not.toContain("VF-OUT1");
  });

  it("includes a pending invitation that has no visit yet", async () => {
    allow("guard");
    await makePendingInvitation("VF-PEND1");

    const res = await guardDataGet(get("/api/guard/data?type=access_snapshot"));
    const body = await res.json();
    const entry = (body.snapshot.codes as SnapshotEntry[]).find(
      (c) => c.code === "VF-PEND1"
    );

    expect(entry).toMatchObject({
      kind: "invitation",
      status: "authorized",
      name: "Pend Vis",
      resident: "Res Snap",
    });
  });

  it("does not duplicate an invitation that already has a visit", async () => {
    allow("guard");
    await makeVisit("VF-UNIQ1");

    const res = await guardDataGet(get("/api/guard/data?type=access_snapshot"));
    const body = await res.json();
    const matches = (body.snapshot.codes as SnapshotEntry[]).filter(
      (c) => c.code === "VF-UNIQ1"
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].kind).toBe("visit");
  });

  it("excludes declined invitations", async () => {
    allow("guard");
    const { invitation } = await makePendingInvitation("VF-DECL1");
    await db
      .update(invitations)
      .set({ status: "declined" })
      .where(eq(invitations.id, invitation.id));

    const res = await guardDataGet(get("/api/guard/data?type=access_snapshot"));
    const body = await res.json();
    const codes = (body.snapshot.codes as SnapshotEntry[]).map((c) => c.code);
    expect(codes).not.toContain("VF-DECL1");
  });
});
