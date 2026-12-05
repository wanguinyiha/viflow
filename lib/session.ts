import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import type { UserRole } from "@/lib/types";

export type SessionUser = {
  userId: string;
  role: UserRole;
  fullName: string;
  email: string;
  hostelId: string | null;
};

/**
 * Resolves the caller AND re-validates their profile against the database on
 * every request. A valid JWT alone is never trusted for authorization: if an
 * admin changes or suspends a user, the very next request sees the new state.
 *
 * Used by proxy.ts (page redirects), requireUser() (API routes), and server
 * components (data access).
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;

  const [profile] = await db
    .select({
      id: profiles.id,
      fullName: profiles.fullName,
      email: profiles.email,
      role: profiles.role,
      hostelId: profiles.hostelId,
    })
    .from(profiles)
    .where(eq(profiles.id, id))
    .limit(1);

  if (!profile) return null;

  return {
    userId: profile.id,
    role: profile.role,
    fullName: profile.fullName,
    email: profile.email,
    hostelId: profile.hostelId,
  };
}
