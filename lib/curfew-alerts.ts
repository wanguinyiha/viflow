import { and, eq, inArray, isNull } from "drizzle-orm";
import { leaveBy } from "@/lib/curfew";
import { db } from "@/lib/db";
import { hostels, invitations, notifications, profiles, visits, visitorProfiles } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/hostel-time";

const MAX_NAMES = 5;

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

      const message = { type: "visitor_late", kind: "alert", entityType: "visit" };
      const names = people.slice(0, MAX_NAMES).map((person) => person.name).join(", ");
      const more = people.length > MAX_NAMES ? ` and ${people.length - MAX_NAMES} more` : "";
      await tx.insert(notifications).values([
        ...staff.map((member) => ({
          ...message,
          userId: member.id,
          title:
            people.length === 1
              ? "1 visitor should have left"
              : `${people.length} visitors should have left`,
          message: `Still inside: ${names}${more}.`,
          link: member.role === "admin" ? "/dashboard/admin/roll-call" : "/dashboard/guard/active",
        })),
        ...people.map((person) => ({
          ...message,
          userId: person.residentId,
          entityId: person.id,
          title: "Your visitor should have left",
          message: `${person.name} had to leave by ${formatDateTime(due.get(person.id)!)}. Please see them out and make sure the guard checks them out.`,
          link: "/dashboard/resident/active",
        })),
      ]);
      return people.length;
    });
  }
  return total;
}
