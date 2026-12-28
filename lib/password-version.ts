/**
 * Identifies which password a session was started with. It is stored in the
 * session at login and compared on every request, so changing the password
 * ends every older session. 0 means "never changed since signup".
 */
export function passwordVersion(changedAt: Date | null): number {
  return changedAt?.getTime() ?? 0;
}
