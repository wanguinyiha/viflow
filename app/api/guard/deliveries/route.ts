import { NextRequest } from "next/server";
import { and, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import { auditLogs, deliveries, profiles, residentProfiles, rooms } from "@/lib/db/schema";
import { DELIVERY_MINUTES } from "@/lib/delivery-times";
import { formatTime } from "@/lib/hostel-time";
import { listDeliveriesInside } from "@/lib/inside";
import { createNotification } from "@/lib/notifications";
import { compareRooms } from "@/lib/room-label";
import { hostelScope } from "@/lib/tenancy";
import { matchCourier } from "@/lib/watchlist";

export const dynamic = "force-dynamic";

const MAX_RESULTS = 8;

const optional = (max: number) =>
  z.string().trim().max(max).nullish().transform((value) => value || null);
const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("let_in"),
    // Made by the page, so sending the form twice records one delivery.
    id: z.uuid(),
    residentId: z.uuid(),
    courierName: z.string().trim().min(2).max(120),
    company: optional(80),
    phone: optional(40),
    plate: optional(20),
    minutes: z.number().refine((n) => (DELIVERY_MINUTES as readonly number[]).includes(n)),
    confirmedDifferent: z.boolean().optional(),
  }),
  z.object({ action: z.literal("left"), id: z.uuid() }),
]);

const livesHere = (hostelId: string | null) =>
  and(
    eq(residentProfiles.status, "active"),
    isNull(profiles.deactivatedAt),
    hostelScope(hostelId, rooms.hostelId)
  );

/** Couriers inside, or with `resident` the residents whose name or room fits. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(["guard", "admin"]);
  if (!auth.ok) return auth.response;

  const query = request.nextUrl.searchParams.get("resident")?.trim();
  if (query === undefined) {
    const inside = await listDeliveriesInside(auth.hostelId);
    return json({
      // Written out, because guards do not get the residents' phone numbers.
      deliveries: inside.map((d) => ({
        id: d.id,
        name: d.name,
        company: d.company,
        hostName: d.hostName,
        block: d.block,
        roomNumber: d.roomNumber,
        since: d.since,
        leaveBy: d.leaveBy,
      })),
    });
  }

  // Short searches would hand out the whole list of residents.
  if (query.length < 2) return json({ residents: [] });
  const pattern = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
  const residents = await db
    .select({
      id: profiles.id,
      name: profiles.fullName,
      block: rooms.block,
      roomNumber: rooms.roomNumber,
    })
    .from(residentProfiles)
    .innerJoin(profiles, eq(profiles.id, residentProfiles.userId))
    .innerJoin(rooms, eq(rooms.id, residentProfiles.roomId))
    .where(
      and(
        livesHere(auth.hostelId),
        or(
          ilike(profiles.fullName, pattern),
          ilike(rooms.roomNumber, pattern),
          ilike(sql`${rooms.block} || '-' || ${rooms.roomNumber}`, pattern)
        )
      )
    )
    .orderBy(profiles.fullName)
    .limit(MAX_RESULTS);
  return json({ residents: residents.sort(compareRooms) });
}

export async function POST(request: Request) {
  const auth = await requireUser(["guard", "admin"]);
  if (!auth.ok) return auth.response;
  const { hostelId, userId: guardId } = auth;

  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return json({ error: "Choose a resident and enter the courier's name" }, { status: 400 });
  }
  const input = parsed.data;

  if (input.action === "left") {
    const left = await db.transaction(async (tx) => {
      const [delivery] = await tx
        .update(deliveries)
        .set({ leftAt: new Date() })
        .where(
          and(
            eq(deliveries.id, input.id),
            isNull(deliveries.leftAt),
            hostelScope(hostelId, deliveries.hostelId)
          )
        )
        .returning({ id: deliveries.id });
      if (!delivery) return false;
      await tx.insert(auditLogs).values({
        action: "delivery_left",
        entityType: "delivery",
        entityId: delivery.id,
        userId: guardId,
        hostelId,
      });
      return true;
    });
    return left
      ? json({ success: true })
      : json({ error: "This delivery is not inside any more" }, { status: 404 });
  }

  const [home] = await db
    .select({ roomId: rooms.id, hostelId: rooms.hostelId, block: rooms.block, room: rooms.roomNumber })
    .from(residentProfiles)
    .innerJoin(profiles, eq(profiles.id, residentProfiles.userId))
    .innerJoin(rooms, eq(rooms.id, residentProfiles.roomId))
    .where(and(eq(profiles.id, input.residentId), livesHere(hostelId)))
    .limit(1);
  if (!home?.hostelId) return json({ error: "Resident not found" }, { status: 404 });

  const match = await matchCourier(hostelId, input);
  if (match && (match.level === "blocked" || !input.confirmedDifferent)) {
    return json(
      { error: "This person may be on the watchlist. Compare their ID.", watchlist: match },
      { status: 409 }
    );
  }

  const enteredAt = new Date();
  const leaveBy = new Date(enteredAt.getTime() + input.minutes * 60_000);
  const hostel = home.hostelId;
  const isNew = await db.transaction(async (tx) => {
    const [delivery] = await tx
      .insert(deliveries)
      .values({
        id: input.id,
        hostelId: hostel,
        residentId: input.residentId,
        roomId: home.roomId,
        courierName: input.courierName,
        company: input.company,
        phone: input.phone,
        plate: input.plate,
        enteredAt,
        leaveBy,
        recordedBy: guardId,
      })
      .onConflictDoNothing()
      .returning({ id: deliveries.id });
    if (!delivery) return false;
    // No name here: the log is kept longer than the courier's details.
    const details = { room: `${home.block} ${home.room}`, minutes: input.minutes };
    await tx.insert(auditLogs).values([
      { action: "delivery_let_in", details },
      ...(match
        ? [{ action: "watchlist_different_person", details: { ...details, matched_by: match.by } }]
        : []),
    ].map((entry) => ({
      ...entry,
      entityType: "delivery",
      entityId: delivery.id,
      userId: guardId,
      hostelId,
    })));
    return true;
  });

  if (isNew) {
    const from = input.company ? ` (${input.company})` : "";
    await createNotification({
      userId: input.residentId,
      title: "Your delivery is here",
      message: `${input.courierName}${from} was let in at ${formatTime(enteredAt)} and must leave by ${formatTime(leaveBy)}.`,
      type: "delivery",
      link: "/dashboard/resident",
    });
  }
  return json({ success: true }, { status: 201 });
}
