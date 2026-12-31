import JoinHostel from "@/components/JoinHostel";
import { requirePage } from "@/lib/page-access";
import { getResidencyState, listJoinableHostels } from "@/lib/residency";

/**
 * Residents see their dashboard once an admin has approved them. Until then
 * every resident page shows the join form or the state of their request.
 */
export default async function ResidentLayout({ children }: { children: React.ReactNode }) {
  const profile = await requirePage("resident");

  const residency = await getResidencyState(profile.id);
  if (residency.state === "active") return children;

  return (
    <JoinHostel
      personName={profile.full_name}
      residency={residency}
      hostels={residency.state === "none" ? await listJoinableHostels(profile.hostel_id) : []}
    />
  );
}
