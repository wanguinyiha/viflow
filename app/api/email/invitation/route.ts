import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { sendInvitationEmail } from "@/lib/email";
import { requireUser } from "@/lib/api-auth";
import { sameHostel } from "@/lib/tenancy";
import { db } from "@/lib/db";
import { invitations, profiles, rooms } from "@/lib/db/schema";
import { reportError } from "@/lib/report-error";

export async function POST(request: Request) {
  const auth = await requireUser(["resident", "admin"]);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const { invitationId } = body as { invitationId?: string };

    if (!invitationId) {
      return NextResponse.json({ error: "Missing invitationId" }, { status: 400 });
    }

    const [invitation] = await db
      .select()
      .from(invitations)
      .where(eq(invitations.id, invitationId))
      .limit(1);

    if (!invitation) {
      return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    }

    const allowed =
      auth.role === "admin"
        ? sameHostel(auth.hostelId, invitation.hostelId)
        : invitation.residentId === auth.userId;
    if (!allowed) {
      return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
    }

    const [resident, room] = await Promise.all([
      db
        .select({ fullName: profiles.fullName })
        .from(profiles)
        .where(eq(profiles.id, invitation.residentId))
        .limit(1)
        .then((r) => r[0]),
      db
        .select({ roomNumber: rooms.roomNumber, block: rooms.block })
        .from(rooms)
        .where(eq(rooms.id, invitation.roomId))
        .limit(1)
        .then((r) => r[0]),
    ]);

    if (!resident || !room) {
      return NextResponse.json({ error: "Incomplete invitation data" }, { status: 400 });
    }

    const { error } = await sendInvitationEmail({
      visitorEmail: invitation.visitorEmail,
      visitorName: invitation.visitorName || "Visitor",
      residentName: resident.fullName,
      roomNumber: room.roomNumber,
      block: room.block,
      visitStart: invitation.visitStart.toISOString(),
      visitEnd: invitation.visitEnd ? invitation.visitEnd.toISOString() : "",
      invitationId: invitation.id,
    });

    if (error) {
      reportError("Email send failed", error);
      // Don't fail the request - email failure shouldn't block the invitation
    }

    return NextResponse.json({ success: true, emailSent: !error });
  } catch (error) {
    reportError("Email API error", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
