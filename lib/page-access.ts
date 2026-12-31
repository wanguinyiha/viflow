import { redirect } from "next/navigation";
import { getMeProfile } from "@/lib/session";
import type { UserRole } from "@/lib/types";

/**
 * Who may open a dashboard page. Used by the layouts in app/dashboard; the
 * pages hold no data themselves, and each API route checks the caller again.
 */
export async function requirePage(role?: UserRole) {
  const profile = await getMeProfile();
  if (!profile) redirect("/login");
  if (role && profile.role !== role) redirect(`/dashboard/${profile.role}`);
  return profile;
}
