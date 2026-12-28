import { and, eq, isNull, ne, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import { hostelScope } from "@/lib/tenancy";

/** Roles a hostel admin may hand out. super_admin is deliberately missing. */
export const assignableRole = z.enum(["admin", "resident", "guard", "visitor"]);

export const updateUserSchema = z.object({
  userId: z.uuid(),
  fullName: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(30).nullish(),
  role: assignableRole.optional(),
});

export const deactivateUserSchema = z.object({ userId: z.uuid() });

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Finds a user this admin may manage, and locks the row until the transaction
 * ends. Fails closed: an admin without a hostel can manage nobody, and users
 * without a hostel (or in another one) are reported as not found.
 */
export async function findManageableUser(
  tx: Tx,
  actorHostelId: string | null | undefined,
  match: SQL
) {
  if (!actorHostelId) return undefined;
  const [user] = await tx
    .select({ id: profiles.id, email: profiles.email, role: profiles.role })
    .from(profiles)
    .where(
      and(match, eq(profiles.hostelId, actorHostelId), ne(profiles.role, "super_admin"))
    )
    .limit(1)
    .for("update");
  return user;
}

/** The admins of a hostel, to notify them. */
export async function listAdminIds(hostelId: string | null): Promise<string[]> {
  const rows = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.role, "admin"),
        isNull(profiles.deactivatedAt),
        hostelScope(hostelId, profiles.hostelId)
      )
    );
  return rows.map((r) => r.id);
}
