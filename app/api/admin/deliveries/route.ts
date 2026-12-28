import { desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import { deliveries, profiles, rooms } from "@/lib/db/schema";
import { hostelScope } from "@/lib/tenancy";

export const dynamic = "force-dynamic";

/** The latest deliveries of this hostel; old ones are deleted by lib/cleanup.ts. */
export async function GET() {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;

  const rows = await db
    .select({
      id: deliveries.id,
      courierName: deliveries.courierName,
      company: deliveries.company,
      phone: deliveries.phone,
      plate: deliveries.plate,
      enteredAt: deliveries.enteredAt,
      leaveBy: deliveries.leaveBy,
      leftAt: deliveries.leftAt,
      residentName: profiles.fullName,
      block: rooms.block,
      roomNumber: rooms.roomNumber,
    })
    .from(deliveries)
    .innerJoin(profiles, eq(profiles.id, deliveries.residentId))
    .innerJoin(rooms, eq(rooms.id, deliveries.roomId))
    .where(hostelScope(auth.hostelId, deliveries.hostelId))
    .orderBy(desc(deliveries.enteredAt))
    .limit(500);
  return json({ deliveries: rows });
}
