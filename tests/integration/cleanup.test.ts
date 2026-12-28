// @vitest-environment node
import { existsSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { deleteOldIdPhotos, expireInvitations } from "@/lib/cleanup";
import { db } from "@/lib/db";
import { hostels, invitations, visitorProfiles, visits } from "@/lib/db/schema";
import * as storage from "@/lib/storage";
import {
  createInvitation,
  createResidentWithRoom,
  createVisit,
  createVisitor,
  resetDb,
  TEST_HOSTEL_ID,
} from "../helpers/db";

type VisitStatus = typeof visits.$inferInsert.status;
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

let home: { residentId: string; roomId: string };
beforeEach(async () => {
  vi.restoreAllMocks();
  await resetDb();
  const { user, room } = await createResidentWithRoom();
  home = { residentId: user.id, roomId: room.id };
});

describe("expiring invitations", () => {
  const invite = (daysPast: number, status: "pending" | "accepted" | "cancelled" = "pending") =>
    // Without an end, an invitation closes one day after its start.
    createInvitation({ ...home, visitStart: daysAgo(daysPast + 1), status });
  const statusOf = async (id: string) =>
    (await db.select().from(invitations).where(eq(invitations.id, id)))[0].status;

  it("expires what nobody used, once its time is over", async () => {
    const over = await invite(0.01);
    const open = await invite(-0.01);
    const cancelled = await invite(5, "cancelled");
    expect(await expireInvitations()).toBe(1);
    expect(await expireInvitations()).toBe(0);
    expect(await Promise.all([over, open, cancelled].map((i) => statusOf(i.id)))).toEqual([
      "expired", "pending", "cancelled",
    ]);
  });

  it.each<[VisitStatus, string, string]>([
    ["authorized", "expired", "expired"],
    ["checked_in", "checked_in", "accepted"],
    ["checked_out", "checked_out", "accepted"],
    ["denied", "denied", "accepted"],
  ])("a visit that is %s becomes %s and its invitation %s", async (before, after, invitation) => {
    const { visitor } = await createVisitor();
    const { id } = await invite(3, "accepted");
    await createVisit({ ...home, visitorId: visitor.id, invitationId: id, status: before });
    await expireInvitations();
    expect((await db.select().from(visits))[0].status).toBe(after);
    expect(await statusOf(id)).toBe(invitation);
  });

  it("handles more than one batch", async () => {
    await db.insert(invitations).values(
      Array.from({ length: 501 }, (_, i) => ({
        ...home,
        visitCode: `VF-${i}`,
        visitorEmail: "a@test.local",
        visitStart: daysAgo(3),
        hostelId: TEST_HOSTEL_ID,
      }))
    );
    expect(await expireInvitations()).toBe(501);
  });
});

describe("deleting ID photos", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);

  /** A visitor whose photo was sent `uploaded` days ago. */
  async function withPhoto(uploaded: number) {
    const { url, fileName } = await storage.saveUpload(new File([PNG], "id.png"), "id-documents");
    const { visitor } = await createVisitor({
      idDocumentUrl: url,
      idDocumentUploadedAt: daysAgo(uploaded),
      idNumber: "12345678",
      idVerified: true,
    });
    const file = path.join(process.cwd(), "uploads", "id-documents", fileName);
    return { visitor, file };
  }
  /** A visit window that ended `ended` days ago. */
  async function visited(visitorId: string, ended: number, status: VisitStatus = "checked_out", hostelId = TEST_HOSTEL_ID) {
    const invitation = await createInvitation({
      ...home, visitorId, hostelId, status: "accepted", visitStart: daysAgo(ended + 1), visitEnd: daysAgo(ended),
    });
    await createVisit({ ...home, visitorId, hostelId, invitationId: invitation.id, status });
  }
  const getVisitor = async (id: string) =>
    (await db.select().from(visitorProfiles).where(eq(visitorProfiles.id, id)))[0];
  const keepFor = (idPhotoDays: number) => db.update(hostels).set({ idPhotoDays });

  it("deletes the file and its link after the hostel's own number of days, and nothing else", async () => {
    await keepFor(10);
    const old = await withPhoto(50);
    await visited(old.visitor.id, 11);
    const recent = await withPhoto(50);
    await visited(recent.visitor.id, 9);

    expect(await deleteOldIdPhotos()).toBe(1);
    expect([existsSync(old.file), existsSync(recent.file)]).toEqual([false, true]);
    expect(await getVisitor(old.visitor.id)).toMatchObject({
      idDocumentUrl: null, idNumber: "12345678", idVerified: true,
    });
    expect((await getVisitor(recent.visitor.id)).idDocumentUrl).toBeTruthy();
    await storage.deleteUpload("id-documents", path.basename(recent.file));
  });

  it.each([
    ["a visit is still to come", 50, -3, "authorized"],
    ["the visitor is still inside", 50, 20, "checked_in"],
    ["the photo is newer than the visit", 2, 20, "checked_out"],
  ] as const)("keeps it while %s", async (_, uploaded, ended, status) => {
    await keepFor(10);
    const { visitor, file } = await withPhoto(uploaded);
    await visited(visitor.id, ended, status);
    expect(await deleteOldIdPhotos()).toBe(0);
    expect(existsSync(file)).toBe(true);
    await storage.deleteUpload("id-documents", path.basename(file));
  });

  it("waits for the last hostel that needs it", async () => {
    const [other] = await db
      .insert(hostels)
      .values({ name: "Other", slug: "other", idPhotoDays: 30 })
      .returning();
    await db.update(hostels).set({ idPhotoDays: 5 }).where(eq(hostels.id, TEST_HOSTEL_ID));
    const { visitor } = await withPhoto(60);
    await visited(visitor.id, 20);
    await visited(visitor.id, 20, "checked_out", other.id);
    expect(await deleteOldIdPhotos()).toBe(0);
    await db.update(hostels).set({ idPhotoDays: 15 }).where(eq(hostels.id, other.id));
    expect(await deleteOldIdPhotos()).toBe(1);
  });

  it("someone never invited is kept for the default 90 days", async () => {
    await keepFor(1);
    const older = await withPhoto(91);
    const newer = await withPhoto(89);
    expect(await deleteOldIdPhotos()).toBe(1);
    expect([existsSync(older.file), existsSync(newer.file)]).toEqual([false, true]);
    await storage.deleteUpload("id-documents", path.basename(newer.file));
  });

  it("a file that cannot be deleted keeps its link, so the next run tries again", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { visitor } = await withPhoto(100);
    const broken = vi.spyOn(storage, "removeUpload").mockRejectedValueOnce(new Error("disk"));
    expect(await deleteOldIdPhotos()).toBe(0);
    expect((await getVisitor(visitor.id)).idDocumentUrl).toBeTruthy();
    expect(error).toHaveBeenCalled();
    broken.mockRestore();
    expect(await deleteOldIdPhotos()).toBe(1);
  });

  it("the database refuses a period outside 1 to 365 days", async () => {
    await expect(db.execute(sql`update hostels set id_photo_days = 0`)).rejects.toThrow();
    await expect(db.execute(sql`update hostels set id_photo_days = 366`)).rejects.toThrow();
  });
});
