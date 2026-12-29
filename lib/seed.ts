// Demo-data seeder shared by POST /api/seed (admin) and `npm run seed:demo`
// (bootstrap on an empty database — used by CI and fresh checkouts).
// The db handle is a parameter and local imports use explicit .ts specifiers
// so plain `node scripts/*.ts` can load this file (Node ESM, no path aliases).
import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import type { db as sharedDb } from "./db";
import { POLICY_VERSION } from "./policy.ts";
import {
  activityReviews,
  auditLogs,
  consents,
  deliveries,
  domainEvents,
  favouriteVisitors,
  hostels,
  idempotencyKeys,
  invitations,
  notifications,
  passwordResetTokens,
  profiles,
  rateLimits,
  residentProfiles,
  rooms,
  vehicles,
  verifications,
  visitLogs,
  visits,
  visitorProfiles,
  watchlistEntries,
} from "./db/schema.ts";

// The seeder only runs query-builder calls; drop the driver-specific $client
// so it accepts both a pooled (route) and single-client (scripts) handle.
type Db = Omit<typeof sharedDb, "$client">;

export async function seedDemo(db: Db): Promise<string[]> {
  const log: string[] = [];

  // 0. Clean existing data (child → parent so FK order never bites)
  const cleanOrder = [
    auditLogs,
    activityReviews,
    notifications,
    visitLogs,
    verifications,
    favouriteVisitors,
    vehicles,
    visits,
    invitations,
    visitorProfiles,
    residentProfiles,
    passwordResetTokens,
    consents,
    idempotencyKeys,
    rateLimits,
    domainEvents,
    deliveries,
    watchlistEntries,
    rooms,
    profiles,
  ] as const;
  for (const table of cleanOrder) {
    await db.delete(table);
  }
  log.push("Cleaned existing data");

  // 0b. Demo hostel — everything seeded below is tagged with it
  const [hostel] = await db
    .insert(hostels)
    .values({ name: "Viflow Demo Hostel", slug: "viflow-demo" })
    .onConflictDoUpdate({
      target: hostels.slug,
      set: { name: "Viflow Demo Hostel", updatedAt: new Date() },
    })
    .returning({ id: hostels.id });
  const hostelId = hostel.id;
  log.push(`Hostel: Viflow Demo Hostel (${hostelId})`);

  // 1. Create demo profiles (passwords live here — bcrypt, same as Auth.js login)
  const demoUsers = [
    { email: "admin@viflow.com", password: "admin123", fullName: "Sarah Mwangi", role: "admin" as const },
    { email: "resident@viflow.com", password: "resident123", fullName: "Tendai Wanjiru", role: "resident" as const },
    { email: "visitor@viflow.com", password: "visitor123", fullName: "Amara Kimani", role: "visitor" as const },
    { email: "guard@viflow.com", password: "guard123", fullName: "James Otieno", role: "guard" as const },
  ];

  const userIds: Record<string, string> = {};

  for (const u of demoUsers) {
    const passwordHash = await bcrypt.hash(u.password, 10);
    const [profile] = await db
      .insert(profiles)
      .values({
        fullName: u.fullName,
        email: u.email,
        passwordHash,
        role: u.role,
        hostelId,
        emailVerifiedAt: new Date(),
      })
      .returning({ id: profiles.id });
    userIds[u.role] = profile.id;
  }
  log.push(`Users: ${Object.keys(userIds).length} ready`);

  // 2. Rooms: Block A (A-01 to A-10), Block B (B-01 to B-10)
  const roomRows: { roomNumber: string; block: string; floor: number; hostelId: string }[] = [];
  for (const block of ["A", "B"]) {
    for (let i = 1; i <= 10; i++) {
      roomRows.push({
        roomNumber: `${block}-${String(i).padStart(2, "0")}`,
        block,
        floor: i <= 5 ? 1 : 2,
        hostelId,
      });
    }
  }
  await db.insert(rooms).values(roomRows);
  log.push(`Rooms: ${roomRows.length} (Block A: A-01 to A-10, Block B: B-01 to B-10)`);

  // 3. Room IDs for the demo data
  const getRoom = async (block: string, roomNumber: string) => {
    const [room] = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(and(eq(rooms.block, block), eq(rooms.roomNumber, roomNumber)))
      .limit(1);
    return room;
  };
  const roomA4 = await getRoom("A", "A-04");
  const roomA1 = await getRoom("A", "A-01");
  const roomB2 = await getRoom("B", "B-02");

  // 4. Resident profile for the demo resident, linked to room A-04
  if (userIds.resident && roomA4) {
    await db.insert(residentProfiles).values({
      userId: userIds.resident,
      roomId: roomA4.id,
      studentNumber: "USIU-2024-001",
      status: "active",
    });
    await db.update(rooms).set({ isOccupied: true }).where(eq(rooms.id, roomA4.id));
    log.push("Resident profile: demo resident linked to room A-4");
  }

  // 5. Demo visitor — fully verified, with vehicle
  let demoVisitorProfileId = "";
  if (userIds.visitor) {
    const [vp] = await db
      .insert(visitorProfiles)
      .values({
        userId: userIds.visitor,
        fullName: "Amara Kimani",
        email: "visitor@viflow.com",
        phone: "+254700123456",
        idNumber: "39284756",
        idVerified: true,
        photoVerified: true,
      })
      .returning({ id: visitorProfiles.id });

    demoVisitorProfileId = vp.id;
    await db
      .insert(vehicles)
      .values({
        visitorId: vp.id,
        registrationNumber: "KDA 123B",
        make: "Toyota",
        model: "Corolla",
        color: "Silver",
        isActive: true,
      })
      .onConflictDoNothing({ target: vehicles.registrationNumber });
    log.push("Demo visitor: verified with vehicle");
  }

  // 6. Extra visitors: accounts of their own, without a password to log in with
  const extraVisitors = [
    { fullName: "Aisha Kwame", email: "aisha@example.com", phone: "+254712345001" },
    { fullName: "Brian Ochieng", email: "brian@example.com", phone: "+254712345002" },
    { fullName: "Chloe Njeri", email: "chloe@example.com", phone: "+254712345003" },
    { fullName: "David Muthoni", email: "david@example.com", phone: "+254712345004" },
  ];

  const visitorProfileIds: string[] = [];
  if (userIds.visitor) {
    for (const v of extraVisitors) {
      try {
        const [account] = await db
          .insert(profiles)
          .values({ ...v, role: "visitor", hostelId, emailVerifiedAt: new Date() })
          .returning({ id: profiles.id });
        const [vp] = await db
          .insert(visitorProfiles)
          .values({
            userId: account.id,
            fullName: v.fullName,
            email: v.email,
            phone: v.phone,
          })
          .returning({ id: visitorProfiles.id });
        visitorProfileIds.push(vp.id);
      } catch (err) {
        log.push(`Visitor ${v.fullName}: ${err instanceof Error ? err.message : "failed"}`);
      }
    }
  }
  log.push(`Extra visitors: ${visitorProfileIds.length}`);

  // 7. Invitations
  const inviteSeeds = [
    { visitorName: "Amara Kimani", visitorEmail: "visitor@viflow.com", reason: "Study session", status: "accepted" as const, visitStart: daysAgo(2), visitEnd: daysFromNow(28), visitorId: demoVisitorProfileId, roomId: roomA4?.id },
    { visitorName: "Aisha Kwame", visitorEmail: "aisha@example.com", reason: "Birthday celebration", status: "accepted" as const, visitStart: daysAgo(1), visitEnd: daysFromNow(29), visitorId: visitorProfileIds[0], roomId: roomA4?.id },
    { visitorName: "Brian Ochieng", visitorEmail: "brian@example.com", reason: "Group project", status: "accepted" as const, visitStart: new Date(), visitEnd: daysFromNow(5), visitorId: visitorProfileIds[1], roomId: roomA1?.id },
    { visitorName: "Chloe Njeri", visitorEmail: "chloe@example.com", reason: "Family visit", status: "pending" as const, visitStart: new Date(), visitEnd: daysFromNow(3), visitorId: visitorProfileIds[2], roomId: roomB2?.id },
    { visitorName: "David Muthoni", visitorEmail: "david@example.com", reason: "Dinner", status: "expired" as const, visitStart: daysAgo(14), visitEnd: daysAgo(10), visitorId: visitorProfileIds[3], roomId: roomA1?.id },
  ];

  const inviteIds: string[] = [];
  for (const inv of inviteSeeds) {
    if (!inv.roomId || !userIds.resident) {
      log.push(`Invite ${inv.visitorName}: missing room or resident`);
      continue;
    }
    try {
      const [row] = await db
        .insert(invitations)
        .values({
          residentId: userIds.resident,
          visitorName: inv.visitorName,
          visitorEmail: inv.visitorEmail,
          visitorId: inv.visitorId || null,
          reason: inv.reason,
          status: inv.status,
          visitStart: inv.visitStart,
          visitEnd: inv.visitEnd,
          roomId: inv.roomId,
          visitCode: generateCode(),
          hostelId,
        })
        .returning({ id: invitations.id });
      inviteIds.push(row.id);
    } catch (err) {
      log.push(
        `Invite ${inv.visitorName}: ${err instanceof Error ? err.message : "failed"}`
      );
    }
  }
  log.push(`Invitations: ${inviteIds.length}`);

  // 8. Visits
  const visitSeeds = [
    { inviteIdx: 0, status: "checked_in" as const, checkedInAt: hoursAgo(3), checkedOutAt: null, visitorId: demoVisitorProfileId, roomId: roomA4?.id },
    { inviteIdx: 1, status: "checked_in" as const, checkedInAt: hoursAgo(2), checkedOutAt: null, visitorId: visitorProfileIds[0], roomId: roomA4?.id },
    { inviteIdx: 2, status: "checked_out" as const, checkedInAt: hoursAgo(5), checkedOutAt: hoursAgo(3), visitorId: visitorProfileIds[1], roomId: roomA1?.id },
  ];

  const visitIds: string[] = [];
  for (const v of visitSeeds) {
    const inviteId = inviteIds[v.inviteIdx];
    if (!inviteId || !v.visitorId || !v.roomId || !userIds.resident) continue;
    try {
      const [row] = await db
        .insert(visits)
        .values({
          visitCode: generateCode(),
          invitationId: inviteId,
          visitorId: v.visitorId,
          residentId: userIds.resident,
          roomId: v.roomId,
          status: v.status,
          checkedInAt: v.checkedInAt,
          checkedOutAt: v.checkedOutAt,
          hostelId,
        })
        .returning({ id: visits.id });
      visitIds.push(row.id);
    } catch (err) {
      log.push(`Visit: ${err instanceof Error ? err.message : "failed"}`);
    }
  }
  log.push(`Visits: ${visitIds.length}`);

  // 9. Visit logs
  for (const visitId of visitIds) {
    await db.insert(visitLogs).values({
      visitId,
      action: "check_in",
      performedBy: userIds.guard ?? null,
    });
  }

  // 10. Verifications — each against the visit's own visitor profile
  for (let i = 0; i < visitIds.length; i++) {
    const visitorId = visitSeeds[i]?.visitorId;
    if (!visitorId) continue;
    await db.insert(verifications).values({
      visitId: visitIds[i],
      visitorId,
      verifiedBy: userIds.guard ?? null,
      status: "verified",
      method: "photo_match",
    });
  }

  // 11. Audit logs
  const auditRows: (typeof auditLogs.$inferInsert)[] = [];
  if (userIds.admin && userIds.resident) {
    auditRows.push({
      userId: userIds.admin,
      action: "user_created",
      entityType: "profile",
      entityId: userIds.resident,
      details: { role: "resident" },
    });
  }
  if (userIds.admin && userIds.guard) {
    auditRows.push({
      userId: userIds.admin,
      action: "user_created",
      entityType: "profile",
      entityId: userIds.guard,
      details: { role: "guard" },
    });
  }
  if (userIds.resident && inviteIds[0]) {
    auditRows.push({
      userId: userIds.resident,
      action: "invitation_created",
      entityType: "invitation",
      entityId: inviteIds[0],
      details: { visitor: "Amara Kimani" },
    });
  }
  if (userIds.guard && visitIds[0]) {
    auditRows.push({
      userId: userIds.guard,
      action: "visit_checked_in",
      entityType: "visit",
      entityId: visitIds[0],
      details: { visitor: "Amara Kimani" },
    });
  }
  if (auditRows.length)
    await db.insert(auditLogs).values(auditRows.map((r) => ({ ...r, hostelId })));

  // 12. DPA consent for every seeded demo account
  const consentUserIds = Object.values(userIds).filter(Boolean);
  if (consentUserIds.length) {
    await db.insert(consents).values(
      consentUserIds.map((userId) => ({
        userId,
        policyVersion: POLICY_VERSION,
      }))
    );
  }

  return log;
}

/** Seed only when no profiles exist — safe bootstrap for fresh databases. */
export async function seedDemoIfEmpty(db: Db): Promise<string[] | null> {
  const [row] = await db.select({ id: profiles.id }).from(profiles).limit(1);
  if (row) return null;
  return seedDemo(db);
}

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}
function daysFromNow(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
}
function hoursAgo(n: number) {
  const d = new Date();
  d.setHours(d.getHours() - n);
  return d;
}
function generateCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ2356789";
  let code = "VF-";
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}
