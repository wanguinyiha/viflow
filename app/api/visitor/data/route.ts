import { NextRequest } from "next/server";
import { desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import { invitations, profiles, rooms, vehicles, visits, visitorProfiles } from "@/lib/db/schema";
import { reportError } from "@/lib/report-error";

export const dynamic = "force-dynamic";

/**
 * Read dispatcher for the visitor dashboard. Resolves the caller's
 * visitor_profile once, then serves profile/invitations/visits.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(["visitor"]);
  if (!auth.ok) return auth.response;

  const type = request.nextUrl.searchParams.get("type");

  try {
    const [visitor] = await db
      .select()
      .from(visitorProfiles)
      .where(eq(visitorProfiles.userId, auth.userId))
      .limit(1);

    switch (type) {
      case "profile": {
        if (!visitor) return json({ data: null });
        const plates = await db
          .select({ plate: vehicles.registrationNumber })
          .from(vehicles)
          .where(eq(vehicles.visitorId, visitor.id));
        return json({ data: { ...visitor, vehicles: plates.map((v) => v.plate) } });
      }

      case "invitations": {
        if (!visitor) return json({ data: [] });
        const data = await db
          .select()
          .from(invitations)
          .leftJoin(profiles, eq(invitations.residentId, profiles.id))
          .leftJoin(rooms, eq(invitations.roomId, rooms.id))
          .where(eq(invitations.visitorEmail, visitor.email))
          .orderBy(desc(invitations.createdAt));

        const rows = data.map((r) => ({
          ...r.invitations,
          resident: r.profiles ? { full_name: r.profiles.fullName } : null,
          room: r.rooms
            ? { room_number: r.rooms.roomNumber, block: r.rooms.block }
            : null,
        }));
        return json({ data: rows });
      }

      case "visits": {
        if (!visitor) return json({ data: [] });
        const data = await db
          .select()
          .from(visits)
          .leftJoin(profiles, eq(visits.residentId, profiles.id))
          .leftJoin(rooms, eq(visits.roomId, rooms.id))
          .where(eq(visits.visitorId, visitor.id))
          .orderBy(desc(visits.createdAt));

        const rows = data.map((r) => ({
          ...r.visits,
          resident: r.profiles ? { full_name: r.profiles.fullName } : null,
          room: r.rooms
            ? { room_number: r.rooms.roomNumber, block: r.rooms.block }
            : null,
        }));
        return json({ data: rows });
      }

      default:
        return json({ error: "Unknown type" }, { status: 400 });
    }
  } catch (error) {
    reportError("Visitor data error", error);
    return json({ error: "Internal server error" }, { status: 500 });
  }
}
