import { cache } from "react";
import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import { passwordVersion } from "@/lib/password-version";
import type { Profile, UserRole } from "@/lib/types";

export type SessionUser = {
  userId: string;
  role: UserRole;
  fullName: string;
  email: string;
  hostelId: string | null;
};

/**
 * The caller's full profile (snake_case, password_hash never selected).
 *
 * Wrapped in React.cache so every consumer inside one request — proxy,
 * the dashboard layout, /api/me, requireUser — shares a single profile
 * round-trip instead of re-querying the same row per call.
 *
 * Returns null for a session started before the last password change, and for
 * a deactivated account.
 */
export const getMeProfile = cache(async (): Promise<
  (Profile & { hostel_id: string | null }) | null
> => {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;

  const [row] = await db
    .select({
      id: profiles.id,
      full_name: profiles.fullName,
      email: profiles.email,
      phone: profiles.phone,
      role: profiles.role,
      hostel_id: profiles.hostelId,
      created_at: profiles.createdAt,
      updated_at: profiles.updatedAt,
      password_changed_at: profiles.passwordChangedAt,
      deactivated_at: profiles.deactivatedAt,
    })
    .from(profiles)
    .where(eq(profiles.id, id))
    .limit(1);

  if (!row) return null;
  const { password_changed_at, deactivated_at, ...profile } = row;
  if (deactivated_at) return null;
  if (session.user.passwordVersion !== passwordVersion(password_changed_at)) return null;

  // Profile types timestamps as ISO strings (matches the JSON the API returns)
  return {
    ...profile,
    created_at: profile.created_at.toISOString(),
    updated_at: profile.updated_at.toISOString(),
  };
});

/**
 * Resolves the caller AND re-validates their profile against the database on
 * every request. A valid JWT alone is never trusted for authorization: if an
 * admin changes or suspends a user, the very next request sees the new state.
 *
 * Used by proxy.ts (page redirects), requireUser() (API routes), and server
 * components (data access). Memoized per request via getMeProfile().
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const profile = await getMeProfile();
  if (!profile) return null;

  return {
    userId: profile.id,
    role: profile.role,
    fullName: profile.full_name,
    email: profile.email,
    hostelId: profile.hostel_id,
  };
}
