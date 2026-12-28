import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { clientIp, recordConsent } from "@/lib/consent";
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
import { extractIdFromImage, type OcrResult } from "@/lib/ocr";
import { POLICY_VERSION } from "@/lib/policy";
import { checkInvitationTransition } from "@/lib/state-machine";
import { saveUpload, UploadError } from "@/lib/storage";
import { assertAllowed, lockInvitation, VisitRuleError } from "@/lib/visit-rules";
import { visitWindow } from "@/lib/visit-window";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  email: z.email().max(254),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().nullable(),
  idNumber: z.string().trim().max(60).optional().nullable(),
  vehiclePlate: z.string().trim().max(20).optional().nullable(),
  invitationId: z.uuid().optional().nullable(),
  consent: z.boolean(),
  file: z.instanceof(File).optional(),
});

/** Why this invitation can no longer be accepted, or null if it can. */
function acceptError(invitation: typeof invitations.$inferSelect): string | null {
  const violation = checkInvitationTransition(invitation.status, "accepted");
  if (violation) return violation;
  const { closesAt } = visitWindow(invitation.visitStart, invitation.visitEnd);
  return closesAt <= new Date() ? "This invitation has expired" : null;
}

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
    const contentType = request.headers.get("content-type") ?? "";
    try {
      if (contentType.includes("multipart/form-data")) {
        // Registration with an optional ID photo: one atomic request so the
        // file is only stored when the account actually gets created.
        const form = await request.formData();
        const str = (key: string) => {
          const value = form.get(key);
          return typeof value === "string" ? value : null;
        };
        const fileValue = form.get("file");
        body = {
          email: str("email"),
          fullName: str("fullName"),
          phone: str("phone"),
          idNumber: str("idNumber"),
          vehiclePlate: str("vehiclePlate"),
          invitationId: str("invitationId") || null,
          consent: str("consent") === "true",
          file: fileValue instanceof File && fileValue.size > 0 ? fileValue : undefined,
        };
      } else {
        body = await request.json();
      }
    } catch {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Email and full name are required" },
        { status: 400 }
      );
    }

    // DPA: no visitor account without an accepted privacy policy.
    if (!parsed.data.consent) {
      return NextResponse.json(
        { error: "Please accept the Privacy Policy to continue." },
        { status: 400 }
      );
    }

    const {
      email,
      fullName,
      phone,
      idNumber,
      vehiclePlate,
      invitationId: invId,
      file,
    } = parsed.data;
    invitationId = invId;

    // Validate the invitation up front: only a pending one may be accepted,
    // and a broken link must fail before any account is created.
    let linkedInvitation: typeof invitations.$inferSelect | undefined;
    if (invitationId) {
      const [row] = await db
        .select()
        .from(invitations)
        .where(eq(invitations.id, invitationId))
        .limit(1);
      if (!row) {
        return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
      }
      const violation = acceptError(row);
      if (violation) {
        return NextResponse.json({ error: violation }, { status: 409 });
      }
      linkedInvitation = row;
    }

    // Optional ID photo: store it and read the ID number locally (tesseract.js).
    let idDocumentUrl: string | null = null;
    let ocrResult: OcrResult | null = null;
    if (file) {
      try {
        const saved = await saveUpload(file, "id-documents");
        idDocumentUrl = saved.url;
      } catch (err) {
        if (err instanceof UploadError) {
          return NextResponse.json({ error: err.message }, { status: 400 });
        }
        throw err;
      }

      try {
        ocrResult = await extractIdFromImage(
          new Uint8Array(await file.arrayBuffer()),
          { declaredIdNumber: idNumber }
        );
      } catch (err) {
        console.error("ID OCR failed:", err);
        // Registration still succeeds — flag the row for manual review.
        ocrResult = {
          extractedIdNumber: null,
          aiConfidenceScore: null,
          aiFlags: ["ocr_failed"],
        };
      }
    }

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
          idDocumentUrl,
          extractedIdNumber: ocrResult?.extractedIdNumber ?? null,
          aiConfidenceScore:
            ocrResult?.aiConfidenceScore != null
              ? String(ocrResult.aiConfidenceScore)
              : null,
          aiFlags: ocrResult?.aiFlags ?? [],
        })
        .returning({ id: visitorProfiles.id });

      visitorProfileId = newVisitorProfile.id;
    } else {
      const updates: Partial<typeof visitorProfiles.$inferInsert> = {
        fullName,
        phone: phone || null,
        idNumber: idNumber || null,
      };
      if (idDocumentUrl) updates.idDocumentUrl = idDocumentUrl;
      if (ocrResult) {
        updates.extractedIdNumber = ocrResult.extractedIdNumber;
        updates.aiConfidenceScore =
          ocrResult.aiConfidenceScore != null
            ? String(ocrResult.aiConfidenceScore)
            : null;
        updates.aiFlags = ocrResult.aiFlags;
      }
      await db
        .update(visitorProfiles)
        .set(updates)
        .where(eq(visitorProfiles.id, existingVisitor.id));
    }

    if (!visitorProfileId) {
      return NextResponse.json({ error: "Failed to create visitor profile" }, { status: 400 });
    }

    await recordConsent(userId!, POLICY_VERSION, clientIp(request));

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
    if (invitationId && linkedInvitation) {
      const linkedInvitationId: string = invitationId;
      const invitation = linkedInvitation;

      await db.transaction(async (tx) => {
        // It may have been cancelled since the first check (OCR is slow).
        assertAllowed(
          acceptError(await lockInvitation(tx, eq(invitations.id, linkedInvitationId)))
        );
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

    return NextResponse.json({ success: true, visitorProfileId, invitationId });
  } catch (error) {
    if (error instanceof VisitRuleError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    // Unique violation: another request created the same visit row
    if (pgErrorCode(error) === "23505") {
      return NextResponse.json({ success: true, invitationId });
    }
    console.error("Visitor registration error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
