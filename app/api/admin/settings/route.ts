import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import { auditLogs, hostels } from "@/lib/db/schema";
import { MAX_ID_PHOTO_DAYS } from "@/lib/policy";

const settingsSchema = z.strictObject({
  idPhotoDays: z.number().int().min(1).max(MAX_ID_PHOTO_DAYS),
});

async function requireHostelAdmin() {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth;
  if (auth.hostelId) return { ...auth, hostelId: auth.hostelId };
  return {
    ok: false as const,
    response: json({ error: "Your account is not linked to a hostel" }, { status: 403 }),
  };
}

const columns = { idPhotoDays: hostels.idPhotoDays };

export async function GET() {
  const auth = await requireHostelAdmin();
  if (!auth.ok) return auth.response;

  const [settings] = await db.select(columns).from(hostels).where(eq(hostels.id, auth.hostelId));
  return json(settings);
}

export async function PATCH(request: Request) {
  const auth = await requireHostelAdmin();
  if (!auth.ok) return auth.response;
  const { hostelId, userId } = auth;

  const body: unknown = await request.json().catch(() => null);
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: `Enter a number of days from 1 to ${MAX_ID_PHOTO_DAYS}` },
      { status: 400 }
    );
  }
  const input = parsed.data;

  await db.transaction(async (tx) => {
    const [before] = await tx
      .select(columns)
      .from(hostels)
      .where(eq(hostels.id, hostelId))
      .for("no key update");
    await tx
      .update(hostels)
      .set(input)
      .where(eq(hostels.id, hostelId));
    await tx.insert(auditLogs).values({
      action: "id_photo_days_changed",
      entityType: "hostel",
      entityId: hostelId,
      details: { old_days: before.idPhotoDays, new_days: input.idPhotoDays },
      userId,
      hostelId,
    });
  });
  return json(input);
}
