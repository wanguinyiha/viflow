export type VisitLookup<T> =
  | { kind: "found"; visit: T }
  | { kind: "not_found" }
  | { kind: "refused"; message: string }
  /** The server could not answer: use the offline snapshot instead. */
  | { kind: "unavailable" };

/** A guard with someone at the gate should not wait longer than this. */
const LOOKUP_TIMEOUT_MS = 5000;

/**
 * Looks a visit code up on the server. "Not found" is only ever reported when
 * the server really said so; an outage must not look like an invalid code.
 */
export async function lookupVisit<T>(code: string): Promise<VisitLookup<T>> {
  try {
    const res = await fetch(`/api/guard/data?type=search&code=${encodeURIComponent(code)}`, {
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (res.status >= 500) return { kind: "unavailable" };
    if (res.status === 401) {
      return { kind: "refused", message: "Your session has ended. Log in again to continue." };
    }

    const body = (await res.json()) as { data?: T | null; error?: string };
    if (!res.ok) {
      return { kind: "refused", message: body.error ?? "This lookup was refused." };
    }
    return body.data ? { kind: "found", visit: body.data } : { kind: "not_found" };
  } catch {
    return { kind: "unavailable" };
  }
}
