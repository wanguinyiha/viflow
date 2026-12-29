import { and, eq, isNull, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import { deliveries, notifications, profiles } from "@/lib/db/schema";

const MAX_NAMES = 5;

/**
 * Tells the guards about couriers who stayed longer than they were let in for.
 * Each courier is reported once: marking them and writing the messages succeed
 * or fail together, and two servers cannot both mark the same one.
 */
export async function alertLateDeliveries(now: Date = new Date()): Promise<number> {
  return db.transaction(async (tx) => {
    const late = await tx
      .update(deliveries)
      .set({ lateAlertAt: now })
      .where(
        and(isNull(deliveries.leftAt), isNull(deliveries.lateAlertAt), lte(deliveries.leaveBy, now))
      )
      .returning({ hostelId: deliveries.hostelId, name: deliveries.courierName });

    for (const [hostelId, couriers] of Map.groupBy(late, (delivery) => delivery.hostelId)) {
      const guards = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(
          and(
            eq(profiles.hostelId, hostelId),
            eq(profiles.role, "guard"),
            isNull(profiles.deactivatedAt)
          )
        );
      if (guards.length === 0) continue;
      const names = couriers.slice(0, MAX_NAMES).map((courier) => courier.name).join(", ");
      const more = couriers.length > MAX_NAMES ? ` and ${couriers.length - MAX_NAMES} more` : "";
      await tx.insert(notifications).values(
        guards.map((guard) => ({
          userId: guard.id,
          type: "delivery_late",
          kind: "alert",
          title: `${couriers.length} ${couriers.length === 1 ? "delivery" : "deliveries"} should have left`,
          message: `Still inside: ${names}${more}.`,
          link: "/dashboard/guard/deliveries",
        }))
      );
    }
    return late.length;
  });
}
