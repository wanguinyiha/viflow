import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import { hostels, invitations, profiles, rooms, visitorProfiles } from "@/lib/db/schema";
import { visitWindow } from "@/lib/visit-window";
import { reportError } from "@/lib/report-error";

export const dynamic = "force-dynamic";

/**
 * Public invitation lookup for /invite/[id], /pass/[id] and /register.
 * Anyone holding the link can call this, so every field is listed by hand:
 * no ID number, phone, or internal ids. The invited email is only returned
 * while the invitation is waiting to be accepted (to prefill the form), and
 * the visit code only once it has been.
 */
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return json({ error: "id required" }, { status: 400 });
  if (!z.uuid().safeParse(id).success) {
    return json({ error: "Invitation not found" }, { status: 404 });
  }

  try {
    const [row] = await db
      .select({
        invitation: invitations,
        residentName: profiles.fullName,
        roomNumber: rooms.roomNumber,
        block: rooms.block,
        hostelName: hostels.name,
        visitingHours: hostels.visitingHours,
        visitorName: visitorProfiles.fullName,
      })
      .from(invitations)
      .innerJoin(profiles, eq(invitations.residentId, profiles.id))
      .innerJoin(rooms, eq(invitations.roomId, rooms.id))
      .leftJoin(visitorProfiles, eq(invitations.visitorId, visitorProfiles.id))
      .leftJoin(hostels, eq(invitations.hostelId, hostels.id))
      .where(eq(invitations.id, id))
      .limit(1);
    if (!row) return json({ error: "Invitation not found" }, { status: 404 });

    const { invitation } = row;
    return json({
      data: {
        id: invitation.id,
        status: invitation.status,
        visit_code: invitation.status === "accepted" ? invitation.visitCode : null,
        visitor_email: invitation.status === "pending" ? invitation.visitorEmail : null,
        visitor_name: invitation.visitorName,
        visit_start: invitation.visitStart,
        visit_end: invitation.visitEnd,
        valid_until: visitWindow(invitation.visitStart, invitation.visitEnd).closesAt,
        reason: invitation.reason,
        vehicle_registration: invitation.vehicleRegistration,
        resident: { full_name: row.residentName },
        room: { room_number: row.roomNumber, block: row.block },
        hostel: row.hostelName ? { name: row.hostelName, visiting_hours: row.visitingHours } : null,
        visitor: row.visitorName ? { full_name: row.visitorName } : null,
      },
    });
  } catch (error) {
    reportError("Public invitation error", error);
    return json({ error: "Internal server error" }, { status: 500 });
  }
}
