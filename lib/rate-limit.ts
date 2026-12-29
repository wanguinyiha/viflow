import crypto from "node:crypto";
import { eq, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";
import { reportError } from "@/lib/report-error";

/**
 * Counts attempts per key in fixed periods. The counts are in the database, so
 * a restart does not clear them and several servers share them.
 */
export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

/** Keys hold addresses and emails, which do not need to be readable. */
const stored = (key: string) => crypto.createHash("sha256").update(key).digest("hex");

export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: Date = new Date()
): Promise<RateLimitResult> {
  const allowed = { ok: true, remaining: limit, retryAfterSeconds: 0 };
  if (process.env.RATE_LIMIT_DISABLED === "1") return allowed;

  const resetAt = new Date(now.getTime() + windowMs);
  const over = sql`${rateLimits.resetAt} <= ${now.toISOString()}::timestamptz`;
  let row: { count: number; resetAt: Date };
  try {
    // One statement, so attempts made at the same moment are all counted.
    [row] = await db
      .insert(rateLimits)
      .values({ key: stored(key), count: 1, resetAt })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`case when ${over} then 1 else least(${rateLimits.count}, ${limit}) + 1 end`,
          resetAt: sql`case when ${over} then excluded.reset_at else ${rateLimits.resetAt} end`,
        },
      })
      .returning({ count: rateLimits.count, resetAt: rateLimits.resetAt });
  } catch (error) {
    // Everything behind a limit needs the database too, so nothing gets past
    // this; it only keeps the real error visible.
    reportError("Login limits", error);
    return allowed;
  }

  const ok = row.count <= limit;
  return {
    ok,
    remaining: Math.max(0, limit - row.count),
    retryAfterSeconds: ok
      ? 0
      : Math.max(1, Math.ceil((row.resetAt.getTime() - now.getTime()) / 1000)),
  };
}

/** Forgets the attempts of a key, for example after a successful login. */
export async function clearRateLimit(key: string): Promise<void> {
  await db.delete(rateLimits).where(eq(rateLimits.key, stored(key)));
}

/** Housekeeping: periods that are over no longer count. */
export async function deleteOldRateLimits(now: Date = new Date()): Promise<void> {
  await db.delete(rateLimits).where(lte(rateLimits.resetAt, now));
}
