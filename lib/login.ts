import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import { clearRateLimit, rateLimit } from "@/lib/rate-limit";

/**
 * Wrong passwords per account, wherever they come from. High enough that a
 * person rarely meets it, because strangers can use it up on purpose; the owner
 * can then still get in by resetting the password.
 */
const MAX_FAILURES = 20;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

const failuresKey = (email: string) => `login-failures:${email.trim().toLowerCase()}`;

export const forgetLoginFailures = (email: string) => clearRateLimit(failuresKey(email));

/**
 * Returns the account when the password is right and the account is in use.
 * "limited" is also what an unknown email gets, so it says nothing about who
 * has an account.
 */
export async function checkLogin(email: string, password: string) {
  // Counted before the check, so guesses made at the same time all count.
  const attempts = await rateLimit(failuresKey(email), MAX_FAILURES, FAILURE_WINDOW_MS);
  if (!attempts.ok) return "limited" as const;

  const [profile] = await db
    .select()
    .from(profiles)
    .where(sql`lower(${profiles.email}) = lower(${email})`)
    .limit(1);
  if (!profile?.passwordHash) return null;

  const valid = await bcrypt.compare(password, profile.passwordHash);
  if (!valid || profile.deactivatedAt) return null;

  await forgetLoginFailures(email);
  return profile;
}
