import { redirect } from "next/navigation";
import { requirePage } from "@/lib/page-access";

/** Sends everyone to the dashboard of their own role. */
export default async function Dashboard() {
  const { role } = await requirePage();
  redirect(`/dashboard/${role}`);
}
