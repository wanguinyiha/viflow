import { NextRequest } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import {
  favouriteVisitors,
  hostels,
  invitations,
  profiles,
  rooms,
  vehicles,
  visitorProfiles,
} from "@/lib/db/schema";

export const dynamic = "force-dynamic";

/**
 * Public invitation lookup for /invite/[id], /pass/[id], and the
 * /register prefill. With `details=1` also resolves the visitor's saved
 * ID/phone/vehicle so the registration form can pre-populate.
 */
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return json({ error: "id required" }, { status: 400 });

  try {
    const rows = await db
      .select()
      .from(invitations)
      .leftJoin(profiles, eq(invitations.residentId, profiles.id))
      .leftJoin(rooms, eq(invitations.roomId, rooms.id))
      .leftJoin(visitorProfiles, eq(invitations.visitorId, visitorProfiles.id))
      .leftJoin(hostels, eq(invitations.hostelId, hostels.id))
      .where(eq(invitations.id, id))
      .limit(1);

    if (!rows[0]) return json({ error: "Invitation not found" }, { status: 404 });

    const r = rows[0];
    const data = {
      ...r.invitations,
      resident: r.profiles ? { full_name: r.profiles.fullName } : null,
      room: r.rooms
        ? { room_number: r.rooms.roomNumber, block: r.rooms.block }
        : null,
      hostel: r.hostels ? { name: r.hostels.name } : null,
      visitor: r.visitor_profiles
        ? {
            full_name: r.visitor_profiles.fullName,
            email: r.visitor_profiles.email,
          }
        : null,
    };

    if (request.nextUrl.searchParams.get("details") !== "1") {
      return json({ data });
    }

    // Register-page prefill: ID number, phone (resident's saved number wins),
    // and an active vehicle plate when the invitation has none.
    const visitorRow = r.visitor_profiles;
    const [vehicle] = visitorRow
      ? await db
          .select({ registration_number: vehicles.registrationNumber })
          .from(vehicles)
          .where(
            and(eq(vehicles.visitorId, visitorRow.id), eq(vehicles.isActive, true))
          )
          .orderBy(desc(vehicles.createdAt))
          .limit(1)
      : [];
    const [fav] = visitorRow
      ? await db
          .select({ visitor_phone: favouriteVisitors.visitorPhone })
          .from(favouriteVisitors)
          .where(eq(favouriteVisitors.visitorId, visitorRow.id))
          .limit(1)
      : [];

    return json({
      data,
      details: {
        id_number: visitorRow?.idNumber ?? "",
        phone: fav?.visitor_phone ?? visitorRow?.phone ?? "",
        vehicle_plate:
          r.invitations.vehicleRegistration ??
          vehicle?.registration_number ??
          "",
      },
    });
  } catch (error) {
    console.error("Public invitation error:", error);
    return json({ error: "Internal server error" }, { status: 500 });
  }
}
