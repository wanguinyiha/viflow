import { signIn as nextAuthSignIn, signOut as nextAuthSignOut } from "next-auth/react";
import { SNAPSHOT_STORAGE_KEY } from "./access-code";
import type { UserRole } from "./types";

export type { UserRole };

/** Logs in; returns what to tell the person when that fails, else null. */
export async function signIn(email: string, password: string): Promise<string | null> {
  try {
    const result = await nextAuthSignIn("credentials", { email, password, redirect: false });
    if (!result.error) return null;
    if (result.code !== "too_many") return "Invalid email or password.";
    return "Too many wrong passwords for this account. Try again in 15 minutes, or reset the password.";
  } catch {
    // Auth.js cannot read a refusal by our own limit per address (limit-by-address.ts).
    return "Logging in did not work. Wait a few minutes and try again.";
  }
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
