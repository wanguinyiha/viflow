import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { consents } from "@/lib/db/schema";

/** First hop of x-forwarded-for, else x-real-ip, else null (local dev). */
export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first;
  return request.headers.get("x-real-ip") || null;
}

/**
 * Record a DPA consent grant for the current policy version, unless the user
 * already has an active (non-withdrawn) consent for that same version.
 */
export async function recordConsent(
  userId: string,
  policyVersion: string,
  ipAddress: string | null
): Promise<void> {
  const [existing] = await db
    .select({ id: consents.id })
    .from(consents)
    .where(
      and(
        eq(consents.userId, userId),
        eq(consents.policyVersion, policyVersion),
        isNull(consents.withdrawnAt)
      )
    )
    .limit(1);

  if (existing) return;

  await db.insert(consents).values({ userId, policyVersion, ipAddress });
}

export type ConsentStatus = {
  policy_version: string;
  status: "granted" | "withdrawn" | "none";
  granted_at: string | null;
  withdrawn_at: string | null;
};

/** The user's consent state for the current policy version. */
export async function getConsentStatus(
  userId: string,
  policyVersion: string
): Promise<ConsentStatus> {
  const [row] = await db
    .select()
    .from(consents)
    .where(
      and(eq(consents.userId, userId), eq(consents.policyVersion, policyVersion))
    )
    .orderBy(desc(consents.grantedAt))
    .limit(1);

  if (!row) {
    return {
      policy_version: policyVersion,
      status: "none",
      granted_at: null,
      withdrawn_at: null,
    };
  }

  return {
    policy_version: policyVersion,
    status: row.withdrawnAt ? "withdrawn" : "granted",
    granted_at: row.grantedAt.toISOString(),
    withdrawn_at: row.withdrawnAt ? row.withdrawnAt.toISOString() : null,
  };
}

/** Withdraw the user's active consent for the current policy version. */
export async function withdrawConsent(
  userId: string,
  policyVersion: string
): Promise<ConsentStatus> {
  const [active] = await db
    .select({ id: consents.id })
    .from(consents)
    .where(
      and(
        eq(consents.userId, userId),
        eq(consents.policyVersion, policyVersion),
        isNull(consents.withdrawnAt)
      )
    )
    .orderBy(desc(consents.grantedAt))
    .limit(1);

  if (active) {
    await db
      .update(consents)
      .set({ withdrawnAt: new Date() })
      .where(eq(consents.id, active.id));
  }

  return getConsentStatus(userId, policyVersion);
}
