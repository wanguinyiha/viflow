import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  invitations,
  profiles,
  vehicles,
  visitorProfiles,
  visits,
} from "@/lib/db/schema";
import { invitationAccepted } from "@/lib/notifications";
import { pgErrorCode } from "@/lib/api-response";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  email: z.email().max(254),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().nullable(),
  idNumber: z.string().trim().max(60).optional().nullable(),
  vehiclePlate: z.string().trim().max(20).optional().nullable(),
  invitationId: z.uuid().optional().nullable(),
});

function generateRandomPassword() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
  const bytes = crypto.randomBytes(12);
  let password = "";
  for (let i = 0; i < 12; i++) {
    password += chars.charAt(bytes[i] % chars.length);
  }
  return password;
}

export async function POST(request: Request) {
  let invitationId: string | null | undefined;
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Email and full name are required" },
        { status: 400 }
      );
    }

    const { email, fullName, phone, idNumber, vehiclePlate, invitationId: invId } =
      parsed.data;
    invitationId = invId;

    // Idempotent: reuse an existing visitor profile for this email
    const [existingVisitor] = await db
      .select({ id: visitorProfiles.id, userId: visitorProfiles.userId })
      .from(visitorProfiles)
      .where(eq(visitorProfiles.email, email))
      .limit(1);

    let userId = existingVisitor?.userId;
    let visitorProfileId = existingVisitor?.id;

    if (!existingVisitor) {
      const [existingProfile] = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(sql`lower(${profiles.email}) = lower(${email})`)
        .limit(1);

      if (existingProfile) {
        userId = existingProfile.id;
      } else {
        // Create the account (random password — visitor can reset via email)
        const passwordHash = await bcrypt.hash(generateRandomPassword(), 10);
        const [created] = await db
          .insert(profiles)
          .values({
            fullName,
            email,
            phone: phone || null,
            role: "visitor",
            passwordHash,
          })
          .returning({ id: profiles.id });
        userId = created.id;
      }

      const [newVisitorProfile] = await db
        .insert(visitorProfiles)
        .values({
          userId: userId!,
          fullName,
          email,
          phone: phone || null,
          idNumber: idNumber || null,
        })
        .returning({ id: visitorProfiles.id });

      visitorProfileId = newVisitorProfile.id;
    } else {
      await db
        .update(visitorProfiles)
        .set({
          fullName,
          phone: phone || null,
          idNumber: idNumber || null,
        })
        .where(eq(visitorProfiles.id, existingVisitor.id));
    }

    if (!visitorProfileId) {
      return NextResponse.json({ error: "Failed to create visitor profile" }, { status: 400 });
    }

    // Add vehicle if provided and not N/A
    if (vehiclePlate && vehiclePlate.toUpperCase() !== "N/A") {
      const [existingVehicle] = await db
        .select({ id: vehicles.id })
        .from(vehicles)
        .where(
          and(
            eq(vehicles.visitorId, visitorProfileId),
            eq(vehicles.registrationNumber, vehiclePlate)
          )
        )
        .limit(1);

      if (!existingVehicle) {
        try {
          await db.insert(vehicles).values({
            visitorId: visitorProfileId,
            registrationNumber: vehiclePlate,
          });
        } catch (err) {
          console.error("Vehicle error:", err);
        }
      }
    }

    // Link the invitation + create the authorized visit in one transaction
    if (invitationId) {
      const linkedInvitationId: string = invitationId;
      const [invitation] = await db
        .select()
        .from(invitations)
        .where(eq(invitations.id, linkedInvitationId))
        .limit(1);

      if (invitation) {
        await db.transaction(async (tx) => {
          await tx
            .update(invitations)
            .set({
              visitorId: visitorProfileId,
              visitorName: fullName,
              status: "accepted",
              updatedAt: new Date(),
            })
            .where(eq(invitations.id, linkedInvitationId));

          await tx.insert(visits).values({
            invitationId: linkedInvitationId,
            visitCode: invitation.visitCode,
            visitorId: visitorProfileId!,
            residentId: invitation.residentId,
            roomId: invitation.roomId,
            hostelId: invitation.hostelId,
            status: "authorized",
          });
        });

        // Notify resident that visitor accepted their invitation
        invitationAccepted({
          residentId: invitation.residentId,
          visitorName: fullName,
          invitationId: linkedInvitationId,
        });
      }
    }

    return NextResponse.json({ success: true, visitorProfileId, invitationId });
  } catch (error) {
    // Unique violation: another request created the same visit row
    if (pgErrorCode(error) === "23505") {
      return NextResponse.json({ success: true, invitationId });
    }
    console.error("Visitor registration error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
