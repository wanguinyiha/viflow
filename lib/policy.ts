/**
 * Privacy policy versioning for DPA consent tracking.
 *
 * Bump POLICY_VERSION whenever the policy text changes in a way that needs a
 * fresh consent grant; consent rows store the exact version a user accepted.
 */
export const POLICY_VERSION = "2026-12-29";

export const POLICY_URL = "/privacy";

/** Days the photos of a visitor and their ID are kept after the last visit, unless a hostel changes it. */
export const DEFAULT_ID_PHOTO_DAYS = 90;
/** Days the details of a courier are kept after they left. */
export const DELIVERY_RECORD_DAYS = 90;
/** Also a database rule on the hostels table. */
export const MAX_ID_PHOTO_DAYS = 365;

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
