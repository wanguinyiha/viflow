import { signIn as nextAuthSignIn, signOut as nextAuthSignOut } from "next-auth/react";
import { SNAPSHOT_STORAGE_KEY } from "./access-code";
import type { UserRole } from "./types";

export type { UserRole };

/**
 * Credentials sign-in against Auth.js. Returns the Auth.js result shape
 * (`{ error }` on failure).
 */
export async function signIn(email: string, password: string) {
  return nextAuthSignIn("credentials", { email, password, redirect: false });
}

/** Removes personal data this browser kept for offline use. */
async function clearDeviceData() {
  try {
    localStorage.removeItem(SNAPSHOT_STORAGE_KEY);
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (/^\/(dashboard|pass|invite|register)(\/|$)/.test(new URL(request.url).pathname)) {
          await cache.delete(request);
        }
      }
    }
  } catch {
    // Storage can be blocked by the browser; that must not stop the logout.
  }
}

export async function signOut() {
  await clearDeviceData();
  await nextAuthSignOut({ callbackUrl: "/login" });
}
