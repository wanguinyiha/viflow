import { and, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  deliveries,
  profiles,
  rooms,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import { hostelScope } from "@/lib/tenancy";

const host = alias(profiles, "host");

/** Every visitor inside the hostel. */
export async function listVisitorsInside(hostelId: string | null) {
  const rows = await db
    .select({
      id: visits.id,
      name: visitorProfiles.fullName,
      hostName: host.fullName,
      block: rooms.block,
      roomNumber: rooms.roomNumber,
      checkedInAt: visits.checkedInAt,
      updatedAt: visits.updatedAt,
    })
    .from(visits)
    .innerJoin(visitorProfiles, eq(visitorProfiles.id, visits.visitorId))
    .innerJoin(host, eq(host.id, visits.residentId))
    .innerJoin(rooms, eq(rooms.id, visits.roomId))
    .where(and(eq(visits.status, "checked_in"), hostelScope(hostelId, visits.hostelId)));

  return rows.map(({ checkedInAt, updatedAt, ...row }) => ({
    ...row,
    since: checkedInAt ?? updatedAt,
  }));
}

/** Every courier who has not left yet. */
export async function listDeliveriesInside(hostelId: string | null) {
  const rows = await db
    .select({
      id: deliveries.id,
      name: deliveries.courierName,
      company: deliveries.company,
      phone: deliveries.phone,
      hostName: host.fullName,
      hostPhone: host.phone,
      block: rooms.block,
      roomNumber: rooms.roomNumber,
      since: deliveries.enteredAt,
      leaveBy: deliveries.leaveBy,
    })
    .from(deliveries)
    .innerJoin(host, eq(host.id, deliveries.residentId))
    .innerJoin(rooms, eq(rooms.id, deliveries.roomId))
    .where(and(isNull(deliveries.leftAt), hostelScope(hostelId, deliveries.hostelId)))
    .orderBy(deliveries.leaveBy);
  return rows;
}
