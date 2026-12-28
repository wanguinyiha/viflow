import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import { leaveBy } from "@/lib/curfew";
import { db } from "@/lib/db";
import {
  deliveries,
  hostels,
  invitations,
  notifications,
  profiles,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import { formatDateTime } from "@/lib/hostel-time";
import type { Tx } from "@/lib/visit-rules";

const MAX_NAMES = 5;

interface LatePerson {
  name: string;
  residentId: string;
  leaveBy: Date;
  visitId?: string;
}

/** One message for each admin and guard, and one for each resident they came to. */
async function tellEveryone(
  tx: Tx,
  hostelId: string,
  people: LatePerson[],
  kind: { one: string; many: string; type: string; guardLink: string; residentLink: string }
) {
  const staff = await tx
    .select({ id: profiles.id, role: profiles.role })
    .from(profiles)
    .where(
      and(
        eq(profiles.hostelId, hostelId),
        inArray(profiles.role, ["admin", "guard"]),
        isNull(profiles.deactivatedAt)
      )
    );
  const message = { type: kind.type, kind: "alert" };
  const names = people.slice(0, MAX_NAMES).map((person) => person.name).join(", ");
  const more = people.length > MAX_NAMES ? ` and ${people.length - MAX_NAMES} more` : "";
  await tx.insert(notifications).values([
    ...staff.map((member) => ({
      ...message,
      userId: member.id,
      title: `${people.length} ${people.length === 1 ? kind.one : kind.many} should have left`,
      message: `Still inside: ${names}${more}.`,
      link: member.role === "admin" ? "/dashboard/admin/roll-call" : kind.guardLink,
    })),
    ...people.map((person) => ({
      ...message,
      userId: person.residentId,
      entityType: person.visitId ? "visit" : null,
      entityId: person.visitId ?? null,
      title: `Your ${kind.one} should have left`,
      message: `${person.name} had to leave by ${formatDateTime(person.leaveBy)}. Please see them out and make sure the guard checks them out.`,
      link: kind.residentLink,
    })),
  ]);
}

/**
 * Tells the admins, guards and hosts about visitors who should have left. Each
 * visit is reported once: marking it and writing the messages succeed or fail
 * together, and two servers cannot both mark the same visit.
 */
export async function alertLateVisitors(now: Date = new Date()): Promise<number> {
  const inside = await db
    .select({
      id: visits.id,
      hostelId: visits.hostelId,
      checkedInAt: visits.checkedInAt,
      updatedAt: visits.updatedAt,
      visitStart: invitations.visitStart,
      visitEnd: invitations.visitEnd,
      curfew: hostels.curfewEnd,
    })
    .from(visits)
    .innerJoin(invitations, eq(invitations.id, visits.invitationId))
    .innerJoin(hostels, eq(hostels.id, visits.hostelId))
    .where(and(eq(visits.status, "checked_in"), isNull(visits.lateAlertAt)));

  const due = new Map(
    inside.map((v) => [v.id, leaveBy({ ...v, checkedInAt: v.checkedInAt ?? v.updatedAt })])
  );
  const late = inside.filter((visit) => due.get(visit.id)! <= now);

  let total = 0;
  for (const [hostelId, group] of Map.groupBy(late, (visit) => visit.hostelId!)) {
    total += await db.transaction(async (tx) => {
      const claimed = await tx
        .update(visits)
        .set({ lateAlertAt: now })
        .where(
          and(
            inArray(visits.id, group.map((visit) => visit.id)),
            // Checked out, or reported by another server, since we looked.
            eq(visits.status, "checked_in"),
            isNull(visits.lateAlertAt)
          )
        )
        .returning({ id: visits.id });
      if (claimed.length === 0) return 0;

      const people = await tx
        .select({ id: visits.id, name: visitorProfiles.fullName, residentId: visits.residentId })
        .from(visits)
        .innerJoin(visitorProfiles, eq(visitorProfiles.id, visits.visitorId))
        .where(inArray(visits.id, claimed.map((visit) => visit.id)))
        .orderBy(visitorProfiles.fullName);
      await tellEveryone(
        tx,
        hostelId,
        people.map((person) => ({ ...person, visitId: person.id, leaveBy: due.get(person.id)! })),
        {
          one: "visitor",
          many: "visitors",
          type: "visitor_late",
          guardLink: "/dashboard/guard/active",
          residentLink: "/dashboard/resident/active",
        }
      );
      return people.length;
    });
  }
  return total;
}

/** The same for couriers who stayed longer than the guard allowed. */
export async function alertLateDeliveries(now: Date = new Date()): Promise<number> {
  return db.transaction(async (tx) => {
    const late = await tx
      .update(deliveries)
      .set({ lateAlertAt: now })
      .where(
        and(isNull(deliveries.leftAt), isNull(deliveries.lateAlertAt), lte(deliveries.leaveBy, now))
      )
      .returning({
        hostelId: deliveries.hostelId,
        name: deliveries.courierName,
        residentId: deliveries.residentId,
        leaveBy: deliveries.leaveBy,
      });
    for (const [hostelId, people] of Map.groupBy(late, (delivery) => delivery.hostelId)) {
      await tellEveryone(tx, hostelId, people, {
        one: "delivery",
        many: "deliveries",
        type: "delivery_late",
        guardLink: "/dashboard/guard/deliveries",
        residentLink: "/dashboard/resident",
      });
    }
    return late.length;
  });
}
