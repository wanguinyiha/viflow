import { NextResponse } from "next/server";

/**
 * Recursively converts camelCase keys to snake_case so API responses keep the
 * exact JSON contract the existing dashboard pages were written against
 * (PostgREST returned snake_case). Dates become ISO strings via JSON.stringify.
 */
export function snakeize<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => snakeize(item)) as unknown as T;
  }
  if (value instanceof Date) {
    return value.toISOString() as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())] = snakeize(v);
    }
    return out as T;
  }
  return value;
}

/** NextResponse.json with automatic camelCase → snake_case conversion. */
export function json<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(snakeize(data) as unknown as T, init);
}

/**
 * Extracts the underlying PostgreSQL SQLSTATE from an error, unwrapping
 * Drizzle's `DrizzleQueryError` wrapper (the real code sits on `.cause`).
 * Never read `.message` off a Drizzle error — it contains the full SQL and
 * bound parameters (including password hashes).
 */
export function pgErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current === "object" && "code" in current) {
      const code = (current as { code?: unknown }).code;
      if (typeof code === "string" && /^\d{5}$/.test(code)) return code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Safe, user-facing message for a failed Postgres statement. */
export function pgMessage(error: unknown): string {
  const code = pgErrorCode(error);
  if (code === "23505") return "A record with that value already exists.";
  if (code === "23503") return "Related record is still in use.";
  return "Internal server error";
}
