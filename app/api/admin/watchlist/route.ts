import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import { auditLogs, watchlistEntries } from "@/lib/db/schema";
import { hostelScope } from "@/lib/tenancy";
import { idKey, phoneKey, plateKey } from "@/lib/watchlist-match";

/** An optional detail; one that could never match anybody is refused. */
const detail = (max: number, key: (value: string) => string | null, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .nullish()
    .transform((value) => value || null)
    .refine((value) => value === null || key(value) !== null, message);

const entrySchema = z.object({
  fullName: z.string().trim().min(2, "Enter the person's name").max(120, "The name is too long"),
  reason: z.string().trim().min(3, "Enter the reason").max(500, "The reason is too long"),
  idNumber: detail(60, idKey, "Enter the full ID number"),
  phone: detail(40, phoneKey, "Enter the full phone number"),
  plate: detail(20, plateKey, "Enter the full number plate"),
  email: z
    .union([z.literal(""), z.email().max(254)], "Enter a valid email address")
    .nullish()
    .transform((value) => value || null),
});

/** This hostel's watchlist. Admins only: it holds accusations about people. */
export async function GET() {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;

  const entries = await db
    .select({
      id: watchlistEntries.id,
      fullName: watchlistEntries.fullName,
      idNumber: watchlistEntries.idNumber,
      email: watchlistEntries.email,
      phone: watchlistEntries.phone,
      plate: watchlistEntries.plate,
      reason: watchlistEntries.reason,
      createdAt: watchlistEntries.createdAt,
    })
    .from(watchlistEntries)
    .where(hostelScope(auth.hostelId, watchlistEntries.hostelId))
    .orderBy(desc(watchlistEntries.createdAt));
  return json({ entries });
}

export async function POST(request: Request) {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;
  const { hostelId, userId } = auth;
  if (!hostelId) {
    return json({ error: "Your account is not linked to a hostel" }, { status: 403 });
  }

  const parsed = entrySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return json({ error: parsed.error.issues[0].message }, { status: 400 });
  }

  const id = await db.transaction(async (tx) => {
    const [entry] = await tx
      .insert(watchlistEntries)
      .values({ ...parsed.data, hostelId, addedBy: userId })
      .returning({ id: watchlistEntries.id });
    await tx.insert(auditLogs).values({
      action: "watchlist_added",
      entityType: "watchlist",
      entityId: entry.id,
      details: { full_name: parsed.data.fullName },
      userId,
      hostelId,
    });
    return entry.id;
  });
  return json({ id }, { status: 201 });
}

export async function DELETE(request: Request) {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;
  const { hostelId, userId } = auth;

  const id = z.uuid().safeParse(new URL(request.url).searchParams.get("id"));
  if (!id.success) return json({ error: "Invalid entry" }, { status: 400 });

  const removed = await db.transaction(async (tx) => {
    const [entry] = await tx
      .delete(watchlistEntries)
      .where(
        and(eq(watchlistEntries.id, id.data), hostelScope(hostelId, watchlistEntries.hostelId))
      )
      .returning({ fullName: watchlistEntries.fullName });
    if (!entry) return false;
    await tx.insert(auditLogs).values({
      action: "watchlist_removed",
      entityType: "watchlist",
      entityId: id.data,
      details: { full_name: entry.fullName },
      userId,
      hostelId,
    });
    return true;
  });
  return removed ? json({ success: true }) : json({ error: "Entry not found" }, { status: 404 });
}
