// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { POST as emailPost } from "@/app/api/email/invitation/route";
import { GET as publicInvitation } from "@/app/api/public/invitation/route";
import { GET as uploadGet } from "@/app/api/uploads/[...path]/route";
import { POST as register } from "@/app/api/visitor/register/route";
import { db } from "@/lib/db";
import {
  auditLogs,
  hostels,
  invitations,
  profiles,
  vehicles,
  visitorProfiles,
  visits,
} from "@/lib/db/schema";
import { deleteUpload, readUpload, saveUpload, UploadError } from "@/lib/storage";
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
vi.mock("@/lib/email", () => ({
  sendInvitationEmail: vi.fn().mockResolvedValue({ error: null }),
}));
vi.mock("@/lib/ocr", () => ({
  extractIdFromImage: vi
    .fn()
    .mockResolvedValue({ extractedIdNumber: null, aiConfidenceScore: null, aiFlags: [] }),
}));

const PNG = [0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4];
const png = () => new File([new Uint8Array(PNG)], "id.png", { type: "image/png" });

function signIn(user: { id: string; role: string; hostelId: string | null }) {
  requireUserMock.mockResolvedValue({
    ok: true,
    userId: user.id,
    role: user.role,
    hostelId: user.hostelId,
  });
}

function post(body: Record<string, unknown>) {
  return register(
    new Request("http://localhost/api/visitor/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fullName: "Someone Else", consent: true, ...body }),
    })
  );
}

function postWithPhoto(fields: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    fullName: "Someone Else",
    consent: "true",
    ...fields,
  })) {
    form.append(key, value);
  }
  form.append("file", png());
  return register(
    new Request("http://localhost/api/visitor/register", { method: "POST", body: form })
  );
}

async function getVisitor(id: string) {
  const [row] = await db.select().from(visitorProfiles).where(eq(visitorProfiles.id, id));
  return row;
}

async function inviteTo(email: string, overrides: Partial<typeof invitations.$inferInsert> = {}) {
  const { user, room } = await createResidentWithRoom();
  return createInvitation({
    residentId: user.id,
    roomId: room.id,
    visitorEmail: email,
    ...overrides,
  });
}

/** A visitor whose ID a guard has already checked. */
async function verifiedVisitor() {
  const created = await createVisitor({
    fullName: "Real Person",
    phone: "0700111222",
    idNumber: "11112222",
  });
  await db
    .update(visitorProfiles)
    .set({ idVerified: true })
    .where(eq(visitorProfiles.id, created.visitor.id));
  return { user: created.user, visitor: await getVisitor(created.visitor.id) };
}

beforeEach(async () => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ ok: false });
  await resetDb();
});

describe("registering with an email that already has an account", () => {
  const stolen = { idNumber: "99998888", phone: "0799999999", vehiclePlate: "KZZ999Z" };

  it("is refused without login, and changes nothing", async () => {
    const { visitor } = await verifiedVisitor();
    for (const email of [visitor.email, visitor.email.toUpperCase()]) {
      expect((await post({ email, ...stolen })).status).toBe(409);
    }
    const admin = await createUser({ role: "admin" });
    expect((await post({ email: admin.email, ...stolen })).status).toBe(409);

    expect(await db.select().from(visitorProfiles)).toEqual([visitor]);
    expect(await db.select().from(vehicles)).toHaveLength(0);
  });

  it("is refused for a different signed-in user", async () => {
    const { visitor } = await verifiedVisitor();
    signIn(await createUser({ role: "visitor" }));
    expect((await post({ email: visitor.email, ...stolen })).status).toBe(409);
    expect(await getVisitor(visitor.id)).toEqual(visitor);
  });

  it("accepts an invitation sent to that email but keeps the saved details", async () => {
    const { visitor } = await verifiedVisitor();
    const invitation = await inviteTo(visitor.email);
    const res = await postWithPhoto({
      email: visitor.email,
      invitationId: invitation.id,
      ...stolen,
    });

    expect(res.status).toBe(200);
    expect((await res.json()).detailsKept).toBe(true);
    expect(await getVisitor(visitor.id)).toEqual(visitor);
    const [visit] = await db.select().from(visits);
    expect(visit).toMatchObject({ visitorId: visitor.id, status: "authorized" });
    const [row] = await db.select().from(invitations);
    expect(row).toMatchObject({ status: "accepted", visitorName: "Real Person" });
  });

  it("lets a first invitation add an ID when the account has none", async () => {
    const { visitor } = await createVisitor({ fullName: "Signed Up" });
    const invitation = await inviteTo(visitor.email);
    const res = await post({
      email: visitor.email,
      invitationId: invitation.id,
      idNumber: "12345678",
    });
    expect((await res.json()).detailsKept).toBe(false);
    expect(await getVisitor(visitor.id)).toMatchObject({
      fullName: "Signed Up",
      idNumber: "12345678",
      idVerified: false,
    });
  });

  it("clears the verified mark when the owner changes their ID, and only then", async () => {
    const { user, visitor } = await verifiedVisitor();
    signIn(user);
    const same = { email: visitor.email, fullName: "New Name", idNumber: "11112222" };
    expect((await post(same)).status).toBe(200);
    expect(await getVisitor(visitor.id)).toMatchObject({
      fullName: "New Name",
      phone: "0700111222",
      idVerified: true,
    });

    expect((await post({ ...same, idNumber: "33334444" })).status).toBe(200);
    expect(await getVisitor(visitor.id)).toMatchObject({
      idNumber: "33334444",
      idVerified: false,
    });
  });

  it("deletes the old ID photo when the owner replaces it", async () => {
    const { user, visitor } = await createVisitor();
    signIn(user);
    const upload = async () => {
      expect((await postWithPhoto({ email: visitor.email })).status).toBe(200);
      return (await getVisitor(visitor.id)).idDocumentUrl!.split("/").pop()!;
    };
    const first = await upload();
    const second = await upload();
    expect(await readUpload("id-documents", first)).toBeNull();
    expect(await readUpload("id-documents", second)).not.toBeNull();
    await deleteUpload("id-documents", second);
  });
});

describe("accepting an invitation", () => {
  it("requires the email it was sent to", async () => {
    const invitation = await inviteTo("guest@test.local");
    const { visitor } = await verifiedVisitor();
    for (const email of [visitor.email, "new@test.local"]) {
      expect((await post({ email, invitationId: invitation.id })).status).toBe(400);
    }
    expect(await db.select().from(visits)).toHaveLength(0);

    const res = await post({ email: "Guest@Test.local", invitationId: invitation.id });
    expect(res.status).toBe(200);
  });

  it("creates no account when the last step fails", async () => {
    const invitation = await inviteTo("guest@test.local");
    // Two submissions at once: only one can accept the invitation.
    const responses = await Promise.all([
      post({ email: "guest@test.local", invitationId: invitation.id }),
      post({ email: "guest@test.local", invitationId: invitation.id }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const accounts = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, "guest@test.local"));
    expect(accounts).toHaveLength(1);
    expect(await db.select().from(visitorProfiles)).toHaveLength(1);
  });

  it("works after a guard already admitted the visitor", async () => {
    const { visitor } = await createVisitor();
    const invitation = await inviteTo(visitor.email);
    await createVisit({
      invitationId: invitation.id,
      visitorId: visitor.id,
      residentId: invitation.residentId,
      roomId: invitation.roomId,
      status: "checked_in",
    });
    const res = await post({ email: visitor.email, invitationId: invitation.id });
    expect(res.status).toBe(200);
    const rows = await db.select().from(visits);
    expect(rows.map((r) => r.status)).toEqual(["checked_in"]);
  });
});

describe("the public invitation link", () => {
  const lookup = (id: string) =>
    publicInvitation(
      new NextRequest(`http://localhost/api/public/invitation?id=${id}&details=1`)
    );

  it("never returns the visitor's ID, phone or internal ids", async () => {
    const { visitor } = await verifiedVisitor();
    const invitation = await inviteTo(visitor.email, { visitorId: visitor.id });
    const res = await lookup(invitation.id);
    expect(res.status).toBe(200);
    const text = await res.text();
    for (const secret of [
      visitor.idNumber!,
      visitor.phone!,
      visitor.id,
      invitation.residentId,
      invitation.roomId,
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("shows the code only once accepted, and the email only before that", async () => {
    const pending = await inviteTo("a@test.local");
    const accepted = await inviteTo("b@test.local", { status: "accepted" });
    expect((await (await lookup(pending.id)).json()).data).toMatchObject({
      visit_code: null,
      visitor_email: "a@test.local",
    });
    expect((await (await lookup(accepted.id)).json()).data).toMatchObject({
      visit_code: accepted.visitCode,
      visitor_email: null,
    });
  });

  it("returns 404 for a malformed id", async () => {
    expect((await lookup("nonsense")).status).toBe(404);
  });
});

describe("ID photos", () => {
  it("open only for the owner and admins of a hostel they were invited to", async () => {
    const { url, fileName } = await saveUpload(png(), "id-documents");
    try {
      const { user, visitor } = await createVisitor({ idDocumentUrl: url });
      await inviteTo(visitor.email, { visitorId: visitor.id });
      const [other] = await db
        .insert(hostels)
        .values({ name: "Other", slug: "other" })
        .returning();
      const open = () =>
        uploadGet(new Request("http://localhost"), {
          params: Promise.resolve({ path: ["id-documents", fileName] }),
        });

      const admin = await createUser({ role: "admin" });
      const people: [Parameters<typeof signIn>[0], number][] = [
        [user, 200],
        [admin, 200],
        [await createUser({ role: "admin", hostelId: other.id }), 404],
        [await createUser({ role: "admin", hostelId: null }), 404],
        [await createUser({ role: "guard" }), 404],
        [await createUser({ role: "resident" }), 404],
        [await createUser({ role: "visitor" }), 404],
      ];
      for (const [person, status] of people) {
        signIn(person);
        expect((await open()).status, `${person.role} ${person.hostelId}`).toBe(status);
      }

      signIn(admin);
      expect((await open()).headers.get("cache-control")).toContain("no-store");
      const audits = await db.select().from(auditLogs);
      expect(audits).toHaveLength(2);
      expect(audits[0]).toMatchObject({
        action: "id_document_viewed",
        userId: admin.id,
        entityId: visitor.id,
        hostelId: TEST_HOSTEL_ID,
      });
    } finally {
      await deleteUpload("id-documents", fileName);
    }
  });

  it("are checked by content, not by the type the browser claims", async () => {
    const fake = new File(["<script>alert(1)</script>"], "id.png", { type: "image/png" });
    await expect(saveUpload(fake, "id-documents")).rejects.toThrow(UploadError);
  });
});

describe("invitation emails", () => {
  it("cannot be sent by an admin of another hostel", async () => {
    const invitation = await inviteTo("guest@test.local");
    const [other] = await db
      .insert(hostels)
      .values({ name: "Other", slug: "other" })
      .returning();
    const send = () =>
      emailPost(
        new Request("http://localhost", {
          method: "POST",
          body: JSON.stringify({ invitationId: invitation.id }),
        })
      );
    signIn(await createUser({ role: "admin", hostelId: other.id }));
    expect((await send()).status).toBe(403);
    signIn(await createUser({ role: "admin" }));
    expect((await send()).status).toBe(200);
  });
});
