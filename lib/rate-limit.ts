/**
 * Fixed-window in-memory rate limiter.
 *
 * The store lives in this process, which matches the standalone single-node
 * deployment (`output: "standalone"`). If ViFlow is ever scaled across
 * instances, swap the Map for a shared store (Redis/Postgres) behind the
 * same `rateLimit()` signature.
 */
export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): RateLimitResult {
  if (process.env.RATE_LIMIT_DISABLED === "1") {
    return { ok: true, remaining: limit, retryAfterSeconds: 0 };
  }

  // Bound memory: once the map grows large, drop expired windows.
  if (buckets.size > 1000) {
    for (const [k, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(k);
    }
  }

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }

  if (bucket.count >= limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  bucket.count += 1;
  return { ok: true, remaining: limit - bucket.count, retryAfterSeconds: 0 };
}

/** Test helper — clears every bucket. */
export function resetRateLimits(): void {
  buckets.clear();
}
