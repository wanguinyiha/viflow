// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { GET as guardData } from "@/app/api/guard/data/route";
import { GET as residentData } from "@/app/api/resident/data/route";
import { GET as openPhoto } from "@/app/api/uploads/[...path]/route";
import { POST as register } from "@/app/api/visitor/register/route";
import { deleteOldPhotos } from "@/lib/cleanup";
import { db } from "@/lib/db";
import { auditLogs, hostels, visitorProfiles, visits } from "@/lib/db/schema";
import { readUpload } from "@/lib/storage";
import {
  createInvitation,
  createResidentWithRoom,
  createUser,
  createVisit,
  createVisitor,
  resetDb,
} from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));
vi.mock("@/lib/ocr", () => ({
  extractIdFromImage: vi.fn().mockResolvedValue({
    extractedIdNumber: "87654321",
    aiConfidenceScore: 41.6,
    aiFlags: ["low_confidence", "id_mismatch"],
  }),
}));
// Photos stay in memory, so these tests leave no files behind.
const { files } = vi.hoisted(() => ({ files: new Map<string, Buffer>() }));
vi.mock("node:fs/promises", () => ({
  mkdir: vi.fn(),
  writeFile: vi.fn(async (path: string, bytes: Buffer) => void files.set(path, bytes)),
  readFile: vi.fn(async (path: string) => {
    if (!files.has(path)) throw new Error("ENOENT");
    return files.get(path);
  }),
  rm: vi.fn(async (path: string) => void files.delete(path)),
}));

const HOUR = 60 * 60 * 1000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR);
const image = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 1])], "photo.jpg");

function signIn(user: { id: string; role: string; hostelId: string | null }) {
  requireUserMock.mockResolvedValue({
    ok: true, userId: user.id, role: user.role, hostelId: user.hostelId,
  });
}
const signOut = () => requireUserMock.mockResolvedValue({ ok: false });

function send(fields: Record<string, string | File>) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ fullName: "Guest One", consent: "true", ...fields })) {
    form.append(key, value);
  }
  return register(new Request("http://localhost/api/visitor/register", { method: "POST", body: form }));
}
const saved = async (email: string) =>
  (await db.select().from(visitorProfiles).where(eq(visitorProfiles.email, email)))[0];
const open = async (url: string) =>
  (await openPhoto(new Request("http://localhost"), {
    params: Promise.resolve({ path: url.replace("/api/uploads/", "").split("/") }),
  })).status;
const lookup = async (code: string) =>
  (await (await guardData(new NextRequest(`http://localhost/api/guard/data?type=search&code=${code}`))).json()).data;

beforeEach(async () => {
  await resetDb();
  files.clear();
  signOut();
});

/** Someone who registered through the form, with both photos, for a visit now. */
async function registeredGuest() {
  const { user: resident, room } = await createResidentWithRoom();
  const invitation = await createInvitation({
    residentId: resident.id, roomId: room.id, visitorEmail: "guest@test.local", visitStart: new Date(),
  });
  const res = await send({
    email: "guest@test.local", idNumber: "12345678", invitationId: invitation.id,
    file: image(), selfie: image(),
  });
  expect(res.status, await res.text()).toBe(200);
  return { resident, invitation, visitor: await saved("guest@test.local") };
}

describe("a guard who looks up a code", () => {
  it("gets both photos and what the computer read, but never the ID number", async () => {
    const { invitation, visitor } = await registeredGuest();
    const guard = await createUser({ role: "guard" });
    signIn(guard);
    const found = await lookup(invitation.visitCode);
    expect(found.id_check).toEqual({
      selfie_url: expect.stringMatching(/^\/api\/uploads\/visitor-photos\/.+\.jpg$/),
      id_document_url: expect.stringMatching(/^\/api\/uploads\/id-documents\/.+\.jpg$/),
      ocr: { status: "read", confidence_score: 41.6, flags: ["low_confidence", "id_mismatch"] },
    });
    expect(JSON.stringify(found)).not.toMatch(/12345678|87654321/);

    expect(await open(found.id_check.selfie_url)).toBe(200);
    expect(await open(found.id_check.id_document_url)).toBe(200);
    const views = await db.select().from(auditLogs);
    expect(views.map((v) => v.action).sort()).toEqual(["id_document_viewed", "visitor_photo_viewed"]);
    expect(views[0]).toMatchObject({ userId: guard.id, entityId: visitor.id });
  });

  it("sees photos only while the visitor may enter or is inside", async () => {
    const { user: resident, room } = await createResidentWithRoom();
    const guard = await createUser({ role: "guard" });
    const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
    const url = "/api/uploads/visitor-photos/11111111-1111-4111-8111-111111111111.jpg";
    const { visitor } = await createVisitor({ photoUrl: url });
    const { readFile } = await import("node:fs/promises");
    vi.mocked(readFile).mockResolvedValue(Buffer.from([1]));

    const cases: [string, typeof visits.$inferInsert.status, number, number, number][] = [
      ["expected now", "authorized", -1, 5, 200],
      ["arriving in half an hour", "authorized", 0.5, 5, 200],
      ["still inside after the end", "checked_in", -30, -6, 200],
      ["expected tomorrow", "authorized", 20, 30, 404],
      ["too late", "authorized", -30, -6, 404],
      ["already left", "checked_out", -1, 5, 404],
      ["turned away", "denied", -1, 5, 404],
    ];
    for (const [name, status, start, end, expected] of cases) {
      await db.delete(visits);
      const invitation = await createInvitation({
        residentId: resident.id, roomId: room.id, visitorId: visitor.id, status: "accepted",
        visitStart: inHours(start), visitEnd: inHours(end),
      });
      await createVisit({
        invitationId: invitation.id, visitorId: visitor.id, residentId: resident.id, roomId: room.id,
        status, visitCode: invitation.visitCode,
      });
      signIn(guard);
      expect(await open(url), name).toBe(expected);
      expect(!!(await lookup(invitation.visitCode)).id_check, name).toBe(expected === 200);
      signIn(await createUser({ role: "guard", hostelId: other.id }));
      expect(await open(url), `${name}, other hostel`).toBe(404);
      signIn(resident);
      expect(await open(url), `${name}, resident`).toBe(404);
    }
    vi.mocked(readFile).mockReset();
  });

  it("gets no photos of someone who has not accepted the invitation", async () => {
    const { user: resident, room } = await createResidentWithRoom();
    const { visitor } = await createVisitor({ photoUrl: "/api/uploads/visitor-photos/x.jpg" });
    const invitation = await createInvitation({
      residentId: resident.id, roomId: room.id, visitorEmail: visitor.email, visitStart: new Date(),
    });
    signIn(await createUser({ role: "guard" }));
    expect(await lookup(invitation.visitCode)).toMatchObject({
      visitor: { id: visitor.id }, id_check: null,
    });
  });
});

describe("the photos themselves", () => {
  it("are not mentioned to residents", async () => {
    const { resident } = await registeredGuest();
    signIn(resident);
    for (const type of ["active", "visitors", "favourites", "invitations", "history"]) {
      const res = await residentData(new NextRequest(`http://localhost/api/resident/data?type=${type}`));
      expect(await res.text(), type).not.toMatch(/uploads|photo_url/);
    }
  });

  it("replace the old ones, and need a new check", async () => {
    const { visitor } = await registeredGuest();
    await db.update(visitorProfiles).set({ photoVerified: true });
    signIn({ id: visitor.userId, role: "visitor", hostelId: null });
    expect((await send({ email: visitor.email, selfie: image() })).status).toBe(200);
    const after = await saved(visitor.email);
    expect(after.photoUrl).not.toBe(visitor.photoUrl);
    expect(after).toMatchObject({ photoVerified: false, idDocumentUrl: visitor.idDocumentUrl });
    expect(files.size).toBe(2);
  });

  it("are all removed when one of them is refused", async () => {
    const res = await send({
      email: "new@test.local", selfie: image(), file: new File(["not an image"], "id.jpg"),
    });
    expect(res.status).toBe(400);
    expect(files.size).toBe(0);
    expect(await saved("new@test.local")).toBeUndefined();
  });

  it("cannot be changed by a stranger who knows the email address", async () => {
    const { visitor } = await createVisitor({ photoUrl: "/api/uploads/visitor-photos/mine.jpg" });
    const { user: resident, room } = await createResidentWithRoom();
    const invitation = await createInvitation({
      residentId: resident.id, roomId: room.id, visitorEmail: visitor.email,
    });
    const res = await send({ email: visitor.email, invitationId: invitation.id, selfie: image() });
    expect(await res.json()).toMatchObject({ detailsKept: true });
    expect((await saved(visitor.email)).photoUrl).toBe("/api/uploads/visitor-photos/mine.jpg");
    expect(files.size).toBe(0);
  });

  it("are both deleted after the hostel's number of days", async () => {
    const { invitation, visitor } = await registeredGuest();
    expect(await deleteOldPhotos()).toBe(0);
    const { invitations } = await import("@/lib/db/schema");
    await db.update(invitations).set({ visitStart: inHours(-24 * 200) }).where(eq(invitations.id, invitation.id));
    await db.update(visitorProfiles).set({
      photoUploadedAt: inHours(-24 * 200), idDocumentUploadedAt: inHours(-24 * 10),
    });
    expect(await deleteOldPhotos()).toBe(1);
    expect(await saved(visitor.email)).toMatchObject({
      photoUrl: null, photoUploadedAt: null, idDocumentUrl: visitor.idDocumentUrl,
    });
    expect(await readUpload("visitor-photos", visitor.photoUrl!.split("/").pop()!)).toBeNull();
  });
});
