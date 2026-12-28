import { NextRequest } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { csvPhone, toCsv } from "@/lib/csv";
import { db } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";
import { formatDateTime, hostelDay } from "@/lib/hostel-time";
import { listDeliveriesInside, listResidentsLivingIn, listVisitorsInside } from "@/lib/inside";
import { bareRoomNumber } from "@/lib/room-label";

export const dynamic = "force-dynamic";

/**
 * Who may be in the building right now, for an emergency. As a file it leaves
 * the system with everyone's phone number, so each download is recorded.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;
  const { hostelId, userId } = auth;

  const [visitors, deliveries, residents] = await Promise.all([
    listVisitorsInside(hostelId),
    listDeliveriesInside(hostelId),
    listResidentsLivingIn(hostelId),
  ]);
  if (request.nextUrl.searchParams.get("format") !== "csv") {
    return json({ visitors, deliveries, residentCount: residents.length });
  }

  const now = new Date();
  await db.insert(auditLogs).values({
    action: "roll_call_downloaded",
    entityType: "hostel",
    entityId: hostelId,
    details: { visitors: visitors.length, deliveries: deliveries.length, residents: residents.length },
    userId,
    hostelId,
  });

  const room = (row: { block: string; roomNumber: string }) => [
    `Block ${row.block}`,
    `Room ${bareRoomNumber(row.block, row.roomNumber)}`,
  ];
  const csv = toCsv([
    [`Roll call of ${formatDateTime(now)}`],
    ["Residents are listed by room. The system does not know who is at home."],
    [],
    ["Safe", "Type", "Name", "Phone", "Block", "Room", "Visiting", "Host phone", "Inside since"],
    ...[
      ...visitors.map((v) => ({ ...v, type: "Visitor" })),
      ...deliveries.map((d) => ({ ...d, type: "Delivery" })),
    ].map((v) => [
      "", v.type, v.name, csvPhone(v.phone), ...room(v), v.hostName, csvPhone(v.hostPhone),
      formatDateTime(v.since),
    ]),
    ...residents.map((r) => ["", "Resident", r.name, csvPhone(r.phone), ...room(r), "", "", ""]),
  ]);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="roll-call-${hostelDay(now)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
