import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import { auditLogs, hostels, rooms } from "@/lib/db/schema";
import { parseRoomsCsv, roomKey } from "@/lib/room-import";
import { bareRoomNumber } from "@/lib/room-label";

const importSchema = z.object({ csv: z.string().max(200_000), save: z.boolean() });

/**
 * Adds rooms from a CSV file. With `save: false` it only reports what would
 * happen. Saving is all or nothing, and rooms that exist are left unchanged.
 */
export async function POST(request: Request) {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;
  const { hostelId, userId } = auth;
  if (!hostelId) {
    return json({ error: "Your account is not linked to a hostel" }, { status: 403 });
  }

  const input = importSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return json({ error: "Choose a CSV file smaller than 200 KB" }, { status: 400 });
  }
  const { rooms: found, errors } = parseRoomsCsv(input.data.csv);
  const save = input.data.save;
  if (save && errors.length > 0) {
    return json({ error: "Fix the errors in the file first", errors }, { status: 400 });
  }

  const result = await db.transaction(async (tx) => {
    // One import at a time per hostel, so two cannot add the same room.
    if (save) {
      await tx
        .select({ id: hostels.id })
        .from(hostels)
        .where(eq(hostels.id, hostelId))
        .for("no key update");
    }
    const existing = await tx
      .select({ block: rooms.block, roomNumber: rooms.roomNumber })
      .from(rooms)
      .where(eq(rooms.hostelId, hostelId));
    const taken = new Set(existing.map(roomKey));
    const added = found.filter((room) => !taken.has(roomKey(room)));

    if (save && added.length > 0) {
      await tx.insert(rooms).values(
        added.map(({ block, roomNumber, floor, capacity }) => ({
          hostelId,
          block,
          roomNumber: bareRoomNumber(block, roomNumber),
          floor,
          capacity,
        }))
      );
      await tx.insert(auditLogs).values({
        action: "rooms_imported",
        entityType: "room",
        details: { added: added.length, skipped: found.length - added.length },
        userId,
        hostelId,
      });
    }
    return { added, skipped: found.length - added.length };
  });

  return json({ ...result, errors }, { status: save ? 201 : 200 });
}
