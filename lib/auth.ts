import { signIn as nextAuthSignIn, signOut as nextAuthSignOut } from "next-auth/react";
import type { UserRole } from "./types";

export type { UserRole };

/**
 * Credentials sign-in against Auth.js. Returns the Auth.js result shape
 * (`{ error }` on failure) instead of Supabase's.
 */
export async function signIn(email: string, password: string) {
  return nextAuthSignIn("credentials", { email, password, redirect: false });
}

export async function signOut() {
  await nextAuthSignOut({ callbackUrl: "/login" });
}
