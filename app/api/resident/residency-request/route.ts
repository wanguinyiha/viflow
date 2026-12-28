import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { pgErrorCode } from "@/lib/api-response";
import { db } from "@/lib/db";
import { profiles, residencyRequests } from "@/lib/db/schema";
import { residencyRequested } from "@/lib/notifications";
import { getResidencyState, listJoinableHostels } from "@/lib/residency";
import { rateLimit } from "@/lib/rate-limit";

const requestSchema = z.object({
  hostelId: z.uuid(),
  roomNote: z.string().trim().min(1).max(60),
  studentNumber: z.string().trim().max(40).optional(),
});

/** A self-registered resident asks a hostel to let them in. */
export async function POST(request: Request) {
  const auth = await requireUser(["resident"]);
  if (!auth.ok) return auth.response;

  const limit = await rateLimit(`residency-request:${auth.userId}`, 5, 10 * 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many requests. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose your hostel and enter your room." }, { status: 400 });
  }
  const { hostelId, roomNote, studentNumber } = parsed.data;

  const joinable = await listJoinableHostels(auth.hostelId);
  if (!joinable.some((hostel) => hostel.id === hostelId)) {
    return NextResponse.json({ error: "You cannot join this hostel." }, { status: 400 });
  }
  const { state } = await getResidencyState(auth.userId);
  if (state === "active" || state === "inactive") {
    return NextResponse.json({ error: "You already have a room." }, { status: 409 });
  }

  try {
    await db.insert(residencyRequests).values({
      userId: auth.userId,
      hostelId,
      roomNote,
      studentNumber: studentNumber || null,
    });
  } catch (error) {
    // The database allows one waiting request per person.
    if (pgErrorCode(error) === "23505") {
      return NextResponse.json({ error: "Your request is already waiting." }, { status: 409 });
    }
    throw error;
  }

  const admins = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.role, "admin"),
        eq(profiles.hostelId, hostelId),
        isNull(profiles.deactivatedAt)
      )
    );
  await residencyRequested({ adminIds: admins.map((a) => a.id), residentName: auth.fullName });

  return NextResponse.json({ ok: true }, { status: 201 });
}
