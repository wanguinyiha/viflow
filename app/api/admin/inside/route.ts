import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { listDeliveriesInside, listVisitorsInside } from "@/lib/inside";

export const dynamic = "force-dynamic";

/** The visitors and couriers inside now, newest first. Residents are not followed. */
export async function GET() {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;

  const [visitors, couriers] = await Promise.all([
    listVisitorsInside(auth.hostelId),
    listDeliveriesInside(auth.hostelId),
  ]);
  const people = [...visitors, ...couriers]
    .map(({ id, name, hostName, block, roomNumber, since }) => ({
      id, name, hostName, block, roomNumber, since,
    }))
    .sort((a, b) => b.since.getTime() - a.since.getTime());
  return json({ people });
}
