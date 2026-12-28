import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { POST } from "@/app/api/admin/crud/route";
import { db } from "@/lib/db";
import { auditLogs, hostels, passwordResetTokens, profiles } from "@/lib/db/schema";
import { createUser, resetDb } from "../helpers/db";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireUser: requireUserMock }));
vi.mock("@/lib/email", () => ({
  sendPasswordResetEmail: vi.fn().mockResolvedValue({ error: null }),
}));

function send(body: unknown) {
  return POST(
    new Request("http://localhost/api/admin/crud", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

function signIn(admin: { id: string; hostelId: string | null }) {
  requireUserMock.mockResolvedValue({
    ok: true,
    userId: admin.id,
    role: "admin",
    hostelId: admin.hostelId,
  });
}

async function makeHostel(slug: string) {
  const [row] = await db.insert(hostels).values({ name: slug, slug }).returning();
  return row;
}

async function getProfile(id: string) {
  const [row] = await db.select().from(profiles).where(eq(profiles.id, id));
  return row;
}

let hostelA: Awaited<ReturnType<typeof makeHostel>>;
let hostelB: Awaited<ReturnType<typeof makeHostel>>;
let adminA: Awaited<ReturnType<typeof createUser>>;

beforeEach(async () => {
  requireUserMock.mockReset();
  await resetDb();
  hostelA = await makeHostel("hostel-a");
  hostelB = await makeHostel("hostel-b");
  adminA = await createUser({ role: "admin", hostelId: hostelA.id });
  signIn(adminA);
});

describe("admin user management stays inside the hostel", () => {
  it("cannot update, deactivate or reset a user of another hostel", async () => {
    const adminB = await createUser({ role: "admin", hostelId: hostelB.id });

    const responses = [
      await send({ action: "update_user", userId: adminB.id, role: "visitor" }),
      await send({ action: "deactivate_user", userId: adminB.id }),
      await send({ action: "reset_password", email: adminB.email }),
    ];

    expect(responses.map((r) => r.status)).toEqual([404, 404, 404]);
    expect((await getProfile(adminB.id)).role).toBe("admin");
    expect(await db.select().from(passwordResetTokens)).toHaveLength(0);
  });

  it("cannot manage a user who has no hostel", async () => {
    const user = await createUser({ role: "guard", hostelId: null });
    const res = await send({ action: "deactivate_user", userId: user.id });
    expect(res.status).toBe(404);
    expect((await getProfile(user.id)).role).toBe("guard");
  });

  it("gives an admin without a hostel no access", async () => {
    const guard = await createUser({ role: "guard", hostelId: hostelA.id });
    signIn(await createUser({ role: "admin", hostelId: null }));
    const res = await send({ action: "deactivate_user", userId: guard.id });
    expect(res.status).toBe(403);
    expect((await getProfile(guard.id)).role).toBe("guard");
  });

  it("cannot grant super_admin when updating or creating a user", async () => {
    const guard = await createUser({ role: "guard", hostelId: hostelA.id });
    const update = await send({
      action: "update_user",
      userId: guard.id,
      role: "super_admin",
    });
    const create = await send({
      action: "create_user",
      email: "boss@test.local",
      password: "secret123",
      fullName: "Boss",
      role: "super_admin",
    });
    expect([update.status, create.status]).toEqual([400, 400]);
    expect((await getProfile(guard.id)).role).toBe("guard");
  });

  it("cannot change their own role or deactivate themselves", async () => {
    const update = await send({
      action: "update_user",
      userId: adminA.id,
      role: "visitor",
    });
    const deactivate = await send({ action: "deactivate_user", userId: adminA.id });
    expect([update.status, deactivate.status]).toEqual([400, 400]);
    expect((await getProfile(adminA.id)).role).toBe("admin");
  });

  it("can manage a user of their own hostel, and it is audited", async () => {
    const guard = await createUser({ role: "guard", hostelId: hostelA.id });

    const update = await send({
      action: "update_user",
      userId: guard.id,
      fullName: "New Name",
    });
    const reset = await send({ action: "reset_password", email: guard.email });
    const deactivate = await send({ action: "deactivate_user", userId: guard.id });

    expect([update.status, reset.status, deactivate.status]).toEqual([200, 200, 200]);
    expect(await getProfile(guard.id)).toMatchObject({
      fullName: "New Name",
      role: "guard",
      deactivatedAt: expect.any(Date),
    });
    expect(await db.select().from(passwordResetTokens)).toHaveLength(1);

    const audits = await db.select().from(auditLogs);
    expect(audits.map((a) => a.action).sort()).toEqual([
      "user_deactivated",
      "user_updated",
    ]);
    expect(audits.every((a) => a.hostelId === hostelA.id)).toBe(true);
    expect(audits.find((a) => a.action === "user_deactivated")?.details).toMatchObject({
      previous_role: "guard",
    });
  });
});
