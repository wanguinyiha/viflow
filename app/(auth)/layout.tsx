import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";

/**
 * Login, signup and forgotten password are not for someone who is logged in.
 * /reset-password is not here: its emailed link must also open while logged in.
 */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (user) redirect(`/dashboard/${user.role}`);
  return children;
}
