import { and, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { leaveBy } from "@/lib/curfew";
import { db } from "@/lib/db";
import {
  hostels,
  invitations,
  profiles,
  residentProfiles,
  rooms,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import { compareRooms } from "@/lib/room-label";
import { hostelScope } from "@/lib/tenancy";

const host = alias(profiles, "host");

/** Every visitor inside the hostel, by room, with when they should leave. */
export async function listVisitorsInside(hostelId: string | null) {
  const rows = await db
    .select({
      id: visits.id,
      name: visitorProfiles.fullName,
      phone: visitorProfiles.phone,
      hostName: host.fullName,
      hostPhone: host.phone,
      block: rooms.block,
      roomNumber: rooms.roomNumber,
      checkedInAt: visits.checkedInAt,
      updatedAt: visits.updatedAt,
      visitStart: invitations.visitStart,
      visitEnd: invitations.visitEnd,
      curfew: hostels.curfewEnd,
    })
    .from(visits)
    .innerJoin(invitations, eq(invitations.id, visits.invitationId))
    .innerJoin(visitorProfiles, eq(visitorProfiles.id, visits.visitorId))
    .innerJoin(host, eq(host.id, visits.residentId))
    .innerJoin(rooms, eq(rooms.id, visits.roomId))
    .innerJoin(hostels, eq(hostels.id, visits.hostelId))
    .where(and(eq(visits.status, "checked_in"), hostelScope(hostelId, visits.hostelId)));

  return rows
    .map(({ checkedInAt, updatedAt, visitStart, visitEnd, curfew, ...row }) => {
      const since = checkedInAt ?? updatedAt;
      return { ...row, since, leaveBy: leaveBy({ checkedInAt: since, visitStart, visitEnd, curfew }) };
    })
    .sort(compareRooms);
}

/** Everyone who lives in the hostel, by room. We do not know who is at home. */
export async function listResidentsLivingIn(hostelId: string | null) {
  const rows = await db
    .select({
      id: profiles.id,
      name: profiles.fullName,
      phone: profiles.phone,
      block: rooms.block,
      roomNumber: rooms.roomNumber,
    })
    .from(residentProfiles)
    .innerJoin(profiles, eq(profiles.id, residentProfiles.userId))
    .innerJoin(rooms, eq(rooms.id, residentProfiles.roomId))
    .where(and(eq(residentProfiles.status, "active"), hostelScope(hostelId, rooms.hostelId)));
  return rows.sort(compareRooms);
}
