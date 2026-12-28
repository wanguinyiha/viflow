import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { CURFEW_FORMAT } from "@/lib/curfew";
import { db } from "@/lib/db";
import { auditLogs, hostels } from "@/lib/db/schema";
import { MAX_ID_PHOTO_DAYS } from "@/lib/policy";

const DAYS_ERROR = `Enter a number of days from 1 to ${MAX_ID_PHOTO_DAYS}`;

/** Each setting is saved on its own; null switches the curfew off. */
const settingsSchema = z.union(
  [
    z.strictObject({
      idPhotoDays: z.number().int().min(1).max(MAX_ID_PHOTO_DAYS),
    }),
    z.strictObject({ curfew: z.string().regex(CURFEW_FORMAT).nullable() }),
  ]
);

async function requireHostelAdmin() {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth;
  if (auth.hostelId) return { ...auth, hostelId: auth.hostelId };
  return {
    ok: false as const,
    response: json({ error: "Your account is not linked to a hostel" }, { status: 403 }),
  };
}

const columns = { idPhotoDays: hostels.idPhotoDays, curfew: hostels.curfewEnd };
/** The database answers "21:00:00". */
const shortTime = (time: string | null) => time && time.slice(0, 5);

export async function GET() {
  const auth = await requireHostelAdmin();
  if (!auth.ok) return auth.response;

  const [settings] = await db.select(columns).from(hostels).where(eq(hostels.id, auth.hostelId));
  return json({ ...settings, curfew: shortTime(settings.curfew) });
}

export async function PATCH(request: Request) {
  const auth = await requireHostelAdmin();
  if (!auth.ok) return auth.response;
  const { hostelId, userId } = auth;

  const body: unknown = await request.json().catch(() => null);
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    const isCurfew = !!body && typeof body === "object" && "curfew" in body;
    return json({ error: isCurfew ? "Enter a time such as 21:00" : DAYS_ERROR }, { status: 400 });
  }
  const input = parsed.data;

  await db.transaction(async (tx) => {
    const [before] = await tx
      .select(columns)
      .from(hostels)
      .where(eq(hostels.id, hostelId))
      .for("no key update");
    const isCurfew = "curfew" in input;
    await tx
      .update(hostels)
      .set(isCurfew ? { curfewEnd: input.curfew } : { idPhotoDays: input.idPhotoDays })
      .where(eq(hostels.id, hostelId));
    await tx.insert(auditLogs).values({
      action: isCurfew ? "curfew_changed" : "id_photo_days_changed",
      entityType: "hostel",
      entityId: hostelId,
      details: isCurfew
        ? { old_curfew: shortTime(before.curfew), new_curfew: input.curfew }
        : { old_days: before.idPhotoDays, new_days: input.idPhotoDays },
      userId,
      hostelId,
    });
  });
  return json(input);
}
