import { asc, and, eq } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { json, pgErrorCode } from "@/lib/api-response";
import { db } from "@/lib/db";
import { auditLogs, profiles, residencyRequests } from "@/lib/db/schema";
import { residencyDecided } from "@/lib/notifications";
import { lockPendingRequest, moveIn, ResidencyError } from "@/lib/residency";
import { hostelScope } from "@/lib/tenancy";

export const dynamic = "force-dynamic";

const decisionSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve"), requestId: z.uuid(), roomId: z.uuid() }),
  z.object({
    decision: z.literal("reject"),
    requestId: z.uuid(),
    note: z.string().trim().max(200).optional(),
  }),
]);

/** People waiting for this hostel's approval, oldest first. */
export async function GET() {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;

  const requests = await db
    .select({
      id: residencyRequests.id,
      roomNote: residencyRequests.roomNote,
      studentNumber: residencyRequests.studentNumber,
      createdAt: residencyRequests.createdAt,
      fullName: profiles.fullName,
      email: profiles.email,
    })
    .from(residencyRequests)
    .innerJoin(profiles, eq(profiles.id, residencyRequests.userId))
    .where(
      and(
        eq(residencyRequests.status, "pending"),
        hostelScope(auth.hostelId, residencyRequests.hostelId)
      )
    )
    .orderBy(asc(residencyRequests.createdAt));
  return json({ requests });
}

export async function POST(request: Request) {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;
  const { hostelId, userId: adminId } = auth;
  if (!hostelId) {
    return json({ error: "Your account is not linked to a hostel" }, { status: 403 });
  }

  const parsed = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid decision" }, { status: 400 });
  const input = parsed.data;

  try {
    const applicantId = await db.transaction(async (tx) => {
      const pending = await lockPendingRequest(tx, hostelId, input.requestId);
      if (input.decision === "approve") {
        await moveIn(tx, {
          userId: pending.userId,
          hostelId,
          roomId: input.roomId,
          studentNumber: pending.studentNumber,
        });
      }

      await tx
        .update(residencyRequests)
        .set({
          status: input.decision === "approve" ? "approved" : "rejected",
          decisionNote: input.decision === "reject" ? input.note || null : null,
          decidedBy: adminId,
          decidedAt: new Date(),
        })
        .where(eq(residencyRequests.id, pending.id));
      await tx.insert(auditLogs).values({
        action: input.decision === "approve" ? "residency_approved" : "residency_rejected",
        entityType: "profile",
        entityId: pending.userId,
        details:
          input.decision === "approve"
            ? { requested_room: pending.roomNote, room_id: input.roomId }
            : { requested_room: pending.roomNote, note: input.note || null },
        userId: adminId,
        hostelId,
      });
      return pending.userId;
    });

    await residencyDecided({ residentId: applicantId, approved: input.decision === "approve" });
    return json({ success: true });
  } catch (error) {
    if (error instanceof ResidencyError) {
      return json({ error: error.message }, { status: error.status });
    }
    // Another admin filled the room a moment earlier.
    if (pgErrorCode(error) === "23505") {
      return json({ error: "Room is already occupied" }, { status: 409 });
    }
    throw error;
  }
}
