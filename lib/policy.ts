/**
 * Privacy policy versioning for DPA consent tracking.
 *
 * Bump POLICY_VERSION whenever the policy text changes in a way that needs a
 * fresh consent grant; consent rows store the exact version a user accepted.
 */
export const POLICY_VERSION = "2026-09-01";

export const POLICY_URL = "/privacy";

/** "September 2026" from a YYYY-MM-DD policy version. */
export function policyVersionLabel(version: string = POLICY_VERSION): string {
  const date = new Date(`${version}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return version;
  return date.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
