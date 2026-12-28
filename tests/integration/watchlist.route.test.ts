// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { DELETE, GET, POST } from "@/app/api/admin/watchlist/route";
import { POST as guardCrud } from "@/app/api/guard/crud/route";
import { GET as guardData } from "@/app/api/guard/data/route";
import { POST as offlineAction } from "@/app/api/guard/offline-actions/route";
import { generateAccessKeyPair, verifySnapshot } from "@/lib/access-code";
import { db } from "@/lib/db";
import { auditLogs, hostels, notifications, vehicles, visits, watchlistEntries } from "@/lib/db/schema";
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

const URL_ = "http://localhost/api";
const SECRET = "Stole a laptop";
let guard: { id: string };
let admin: { id: string };
let residentId: string;

function as(user: { id: string }, role: string, hostelId: string | null = TEST_HOSTEL_ID) {
  requireUserMock.mockImplementation(async (roles: string[]) =>
    roles.includes(role)
      ? { ok: true, userId: user.id, role, hostelId }
      : { ok: false, response: new Response(null, { status: 403 }) }
  );
}
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

async function list(over: Partial<typeof watchlistEntries.$inferInsert>) {
  const [row] = await db
    .insert(watchlistEntries)
    .values({ hostelId: TEST_HOSTEL_ID, fullName: "Listed Person", reason: SECRET, ...over })
    .returning();
  return row;
}
/** Someone with a visit, or only an invitation, who may come in right now. */
async function expectVisitor(
  over: Parameters<typeof createVisitor>[0] = {},
  { registered = true } = {}
) {
  const { user, room } = await createResidentWithRoom();
  residentId = user.id;
  const { visitor } = await createVisitor({ fullName: "Asha Otieno", ...over });
  const base = { residentId: user.id, roomId: room.id, visitorId: visitor.id };
  const invitation = await createInvitation({
    ...base, status: "accepted", visitorEmail: visitor.email,
    ...(!registered && { visitorId: null }),
  });
  const visit = registered
    ? await createVisit({
        ...base, invitationId: invitation.id, visitCode: invitation.visitCode, status: "authorized",
      })
    : null;
  return { visitor, invitation, visitId: visit?.id ?? "" };
}
async function gate(body: Record<string, unknown>) {
  const res = await guardCrud(new NextRequest(URL_, post(body)));
  return { status: res.status, ...(await res.json()) };
}
async function search(code: string) {
  const res = await guardData(new NextRequest(`${URL_}?type=search&code=${code}`));
  return (await res.json()).data;
}
const checkIn = (visitId: string, over = {}) => gate({ action: "check_in_visit", visitId, ...over });
const alerts = () =>
  db.select().from(notifications).where(eq(notifications.type, "watchlist_match"));
const audited = async () => (await db.select().from(auditLogs)).map((row) => row.action);

beforeEach(async () => {
  await resetDb();
  guard = await createUser({ role: "guard" });
  admin = await createUser({ role: "admin" });
  as(guard, "guard");
});

describe("managing the list", () => {
  const add = (body: unknown) => POST(new Request(URL_, post(body)));

  it("adds, shows and deletes a person, and records who did it", async () => {
    as(admin, "admin");
    const res = await add({
      fullName: " Peter Kamau ", idNumber: "12345678", email: "", phone: "", plate: "", reason: SECRET,
    });
    expect(res.status).toBe(201);
    const { id } = await res.json();
    const { entries } = await (await GET()).json();
    expect(entries).toMatchObject([
      { id, full_name: "Peter Kamau", id_number: "12345678", email: null, phone: null, reason: SECRET },
    ]);

    expect((await DELETE(new Request(`${URL_}?id=${id}`))).status).toBe(200);
    expect(await db.select().from(watchlistEntries)).toEqual([]);
    const logs = await db.select().from(auditLogs);
    expect(logs.map((l) => [l.action, l.userId])).toEqual([
      ["watchlist_added", admin.id],
      ["watchlist_removed", admin.id],
    ]);
    // The accusation itself does not live on in the log.
    expect(JSON.stringify(logs)).not.toContain(SECRET);
  });

  it.each([
    [{ reason: SECRET }],
    [{ fullName: "Peter Kamau" }],
    [{ fullName: "Peter Kamau", reason: SECRET, idNumber: "12" }],
    [{ fullName: "Peter Kamau", reason: SECRET, phone: "0712" }],
    [{ fullName: "Peter Kamau", reason: SECRET, email: "nope" }],
    [null],
  ])("refuses %o", async (body) => {
    as(admin, "admin");
    expect((await add(body)).status).toBe(400);
  });

  it("is closed to guards, other hostels and admins without a hostel", async () => {
    const entry = await list({});
    const remove = () => DELETE(new Request(`${URL_}?id=${entry.id}`));
    expect((await GET()).status).toBe(403);
    expect((await add({ fullName: "Peter Kamau", reason: SECRET })).status).toBe(403);
    expect((await remove()).status).toBe(403);

    const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
    for (const hostelId of [other.id, null]) {
      as(admin, "admin", hostelId);
      expect((await (await GET()).json()).entries).toEqual([]);
      expect((await remove()).status).toBe(404);
    }
    expect((await add({ fullName: "Peter Kamau", reason: SECRET })).status).toBe(403);
    expect(await db.select().from(watchlistEntries)).toHaveLength(1);
  });
});

describe("a certain match", () => {
  it("is shown without the reason and cannot be checked in", async () => {
    await list({ idNumber: "12-345-678" });
    const { invitation, visitId } = await expectVisitor({ idNumber: "12345678" });

    const found = await search(invitation.visitCode);
    expect(found.watchlist).toEqual({
      level: "blocked", by: ["ID number"], name: "Listed Person", id_ending: "678",
    });
    expect(JSON.stringify(found)).not.toContain(SECRET);

    for (const over of [{}, { confirmedDifferent: true }]) {
      expect((await checkIn(visitId, over)).status).toBe(403);
    }
    expect((await db.select().from(visits))[0].status).toBe("authorized");
  });

  it("also stops an invitation that has no visit yet", async () => {
    const { invitation, visitor } = await expectVisitor({}, { registered: false });
    await list({ email: visitor.email.toUpperCase() });
    expect((await search(invitation.visitCode)).watchlist.level).toBe("blocked");
    const res = await gate({ action: "check_in_from_invitation", invitationId: invitation.id });
    expect(res.status).toBe(403);
    expect(await db.select().from(visits)).toEqual([]);
  });

  it("alerts the admins, not the resident, when the guard denies entry", async () => {
    await list({ idNumber: "12345678" });
    const { visitId } = await expectVisitor({ idNumber: "12345678" });
    expect((await gate({ action: "deny_visit", visitId })).status).toBe(200);
    const sent = await alerts();
    expect(sent.map((n) => n.userId)).toEqual([admin.id]);
    const toResident = await db
      .select().from(notifications).where(eq(notifications.userId, residentId));
    expect(toResident).toHaveLength(1);
    expect(JSON.stringify(toResident)).not.toMatch(/watchlist/i);
  });

  it("alerts the admins when an invitation is declined", async () => {
    const { invitation, visitor } = await expectVisitor({}, { registered: false });
    await list({ email: visitor.email });
    await gate({ action: "decline_invitation", invitationId: invitation.id });
    expect(await alerts()).toHaveLength(1);
  });
});

describe("a possible match", () => {
  it("needs the guard to confirm it is someone else, which is recorded", async () => {
    await list({ fullName: "Otieno Asha" });
    const { invitation, visitId } = await expectVisitor();
    expect((await search(invitation.visitCode)).watchlist).toMatchObject({
      level: "possible", by: ["name"], id_ending: null,
    });
    expect((await checkIn(visitId)).status).toBe(409);
    expect((await checkIn(visitId, { confirmedDifferent: "yes" })).status).toBe(409);
    expect((await checkIn(visitId, { confirmedDifferent: true })).status).toBe(200);
    expect(await audited()).toContain("watchlist_different_person");
  });

  it("finds a registered car", async () => {
    await list({ plate: "KDA 123A" });
    const { invitation, visitor } = await expectVisitor();
    await db.insert(vehicles).values({ visitorId: visitor.id, registrationNumber: "KDA123A" });
    expect((await search(invitation.visitCode)).watchlist.by).toEqual(["number plate"]);
  });
});

it("ignores the watchlist of another hostel, and lets everyone else in", async () => {
  const [other] = await db.insert(hostels).values({ name: "Other", slug: "other" }).returning();
  await list({ hostelId: other.id, idNumber: "12345678" });
  await list({ idNumber: "87654321" });
  const { invitation, visitId } = await expectVisitor({ idNumber: "12345678" });
  expect((await search(invitation.visitCode)).watchlist).toBeNull();
  expect((await checkIn(visitId)).status).toBe(200);
  expect(await alerts()).toEqual([]);
});

describe("without a connection", () => {
  it("carries the warning in the signed list, for visits and invitations", async () => {
    const keys = await generateAccessKeyPair();
    vi.stubEnv("ACCESS_CODE_PRIVATE_KEY", keys.privateKey);
    await list({ idNumber: "12345678" });
    const listed = await expectVisitor({ idNumber: "12345678" });
    const invited = await expectVisitor({ idNumber: "12345678" }, { registered: false });
    const stranger = await expectVisitor();

    const res = await guardData(new NextRequest(`${URL_}?type=access_snapshot`));
    const { snapshot } = await res.json();
    const levels = Object.fromEntries(
      snapshot.codes.map((c: { code: string; watchlist?: { level: string } }) => [c.code, c.watchlist?.level])
    );
    expect(levels).toEqual({
      [listed.invitation.visitCode]: "blocked",
      [invited.invitation.visitCode]: "blocked",
      [stranger.invitation.visitCode]: undefined,
    });
    expect(JSON.stringify(snapshot)).not.toContain(SECRET);

    expect((await verifySnapshot(keys.publicKey, snapshot)).ok).toBe(true);
    // Removing the warning breaks the signature.
    for (const code of snapshot.codes) delete code.watchlist;
    expect((await verifySnapshot(keys.publicKey, snapshot)).ok).toBe(false);
    vi.unstubAllEnvs();
  });

  const send = (visitId: string, over = {}) =>
    offlineAction(
      new Request(URL_, post({ action: "check_in", visitId, ageMs: 1000, ...over }))
    ).then((res) => res.json());

  it("saves an entry that already happened, once, and alerts the admins", async () => {
    await list({ idNumber: "12345678" });
    const { visitId } = await expectVisitor({ idNumber: "12345678" });
    expect((await send(visitId, { confirmedDifferent: true })).result).toBe("saved");
    expect((await send(visitId, { confirmedDifferent: true })).result).toBe("saved");
    expect((await db.select().from(visits))[0].status).toBe("checked_in");
    expect((await alerts()).map((n) => n.userId)).toEqual([admin.id]);
  });

  it("only records a possible match that the guard had checked", async () => {
    await list({ fullName: "Asha Otieno" });
    const { visitId } = await expectVisitor();
    await send(visitId, { confirmedDifferent: true });
    expect(await alerts()).toEqual([]);
    expect(await audited()).toContain("watchlist_different_person");
  });
});
