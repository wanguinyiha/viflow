import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { clientIp } from "@/lib/client-ip";
import { recordConsent } from "@/lib/consent";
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
import { limitByAddress } from "@/lib/limit-by-address";
import { extractIdFromImage, type OcrResult } from "@/lib/ocr";
import { POLICY_VERSION } from "@/lib/policy";
import { checkInvitationTransition } from "@/lib/state-machine";
import { deleteUpload, saveUpload, UploadError } from "@/lib/storage";
import { assertAllowed, lockInvitation, VisitRuleError } from "@/lib/visit-rules";
import { visitWindow } from "@/lib/visit-window";
import type { PhotoKind } from "@/lib/visitor-photos";
import { reportError } from "@/lib/report-error";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  email: z.email().max(254),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().nullable(),
  idNumber: z.string().trim().max(60).optional().nullable(),
  vehiclePlate: z.string().trim().max(20).optional().nullable(),
  invitationId: z.uuid().optional().nullable(),
  consent: z.boolean(),
  /** Photo of the ID, and one of their face. */
  file: z.instanceof(File).optional(),
  selfie: z.instanceof(File).optional(),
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

const ACCOUNT_EXISTS =
  "An account with this email already exists. Log in to update your details.";

/**
 * Visitor registration, open to the public. Because anyone can type any email
 * address, an email that already has an account is only ever edited by its
 * signed-in owner. Someone holding an invitation sent to that address may still
 * accept it, but the saved details stay as they are (see `mayFillBlanks`).
 */
export async function POST(request: Request) {
  const refusal = await limitByAddress(request, "visitor-registration");
  if (refusal) return refusal;

  // New photos that are on disk but not yet saved to a profile.
  let unsaved: { kind: PhotoKind; fileName: string }[] = [];
  const store = async (photo: File, kind: PhotoKind) => {
    const { url, fileName } = await saveUpload(photo, kind);
    unsaved.push({ kind, fileName });
    return url;
  };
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
        const photo = (key: string) => {
          const value = form.get(key);
          return value instanceof File && value.size > 0 ? value : undefined;
        };
        body = {
          email: str("email"),
          fullName: str("fullName"),
          phone: str("phone"),
          idNumber: str("idNumber"),
          vehiclePlate: str("vehiclePlate"),
          invitationId: str("invitationId") || null,
          consent: str("consent") === "true",
          file: photo("file"),
          selfie: photo("selfie"),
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
      selfie,
    } = parsed.data;
    const invitationId = invId ?? undefined;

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
      if (row.visitorEmail.trim().toLowerCase() !== email.toLowerCase()) {
        return NextResponse.json(
          { error: "Use the email address this invitation was sent to." },
          { status: 400 }
        );
      }
      linkedInvitation = row;
    }

    const [account] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(sql`lower(${profiles.email}) = lower(${email})`)
      .limit(1);
    const [visitor] = account
      ? await db
          .select()
          .from(visitorProfiles)
          .where(eq(visitorProfiles.userId, account.id))
          .limit(1)
      : [];

    let isOwner = false;
    if (account) {
      const auth = await requireUser();
      isOwner = auth.ok && auth.userId === account.id;
      if (!isOwner && !linkedInvitation) {
        return NextResponse.json({ error: ACCOUNT_EXISTS }, { status: 409 });
      }
    }

    // A profile created by plain signup has no ID yet. Its first invitation may
    // add one, but nothing already saved or verified is ever replaced.
    const mayFillBlanks =
      !!visitor &&
      !visitor.idVerified &&
      !visitor.idNumber &&
      !visitor.idDocumentUrl &&
      !visitor.photoUrl;
    const mayEdit = !visitor || isOwner || mayFillBlanks;

    const details: Partial<typeof visitorProfiles.$inferInsert> = {};
    if (selfie && mayEdit) {
      details.photoUrl = await store(selfie, "visitor-photos");
      details.photoUploadedAt = new Date();
      details.photoVerified = false;
    }

    // Optional ID photo: store it and read the ID number locally (tesseract.js).
    if (file && mayEdit) {
      details.idDocumentUrl = await store(file, "id-documents");
      details.idDocumentUploadedAt = new Date();

      let ocr: OcrResult;
      try {
        ocr = await extractIdFromImage(new Uint8Array(await file.arrayBuffer()), {
          declaredIdNumber: idNumber,
        });
      } catch (err) {
        reportError("ID OCR failed", err);
        // Registration still succeeds — flag the row for manual review.
        ocr = { extractedIdNumber: null, aiConfidenceScore: null, aiFlags: ["ocr_failed"] };
      }
      details.extractedIdNumber = ocr.extractedIdNumber;
      details.aiConfidenceScore =
        ocr.aiConfidenceScore != null ? String(ocr.aiConfidenceScore) : null;
      details.aiFlags = ocr.aiFlags;
    }

    if (mayEdit) {
      if (phone && (isOwner || !visitor?.phone)) details.phone = phone;
      if (idNumber) details.idNumber = idNumber;
      if (isOwner) details.fullName = fullName;
      // A guard checked the old ID, not this one.
      if (details.idDocumentUrl || (idNumber && idNumber !== visitor?.idNumber)) {
        details.idVerified = false;
      }
    }

    const passwordHash = account ? null : await bcrypt.hash(generateRandomPassword(), 10);
    const plate =
      vehiclePlate && vehiclePlate.toUpperCase() !== "N/A" ? vehiclePlate : null;

    // Everything is saved together, or not at all.
    const saved = await db.transaction(async (tx) => {
      if (linkedInvitation) {
        // It may have been cancelled since the first check (OCR is slow).
        assertAllowed(
          acceptError(await lockInvitation(tx, eq(invitations.id, linkedInvitation.id)))
        );
      }

      let userId = account?.id;
      if (!userId) {
        // Random password — the visitor can set their own with a reset email.
        const [created] = await tx
          .insert(profiles)
          .values({ fullName, email, phone: phone || null, role: "visitor", passwordHash })
          .returning({ id: profiles.id });
        userId = created.id;
      }

      let visitorProfileId = visitor?.id;
      if (!visitorProfileId) {
        const [created] = await tx
          .insert(visitorProfiles)
          .values({ ...details, userId, fullName, email })
          .returning({ id: visitorProfiles.id });
        visitorProfileId = created.id;
      } else if (Object.keys(details).length > 0) {
        await tx
          .update(visitorProfiles)
          .set(details)
          .where(eq(visitorProfiles.id, visitorProfileId));
      }

      if (plate && mayEdit) {
        // A plate already registered to someone stays with them.
        await tx
          .insert(vehicles)
          .values({ visitorId: visitorProfileId, registrationNumber: plate })
          .onConflictDoNothing();
      }

      const visitorName = details.fullName ?? visitor?.fullName ?? fullName;
      if (linkedInvitation) {
        await tx
          .update(invitations)
          .set({
            visitorId: visitorProfileId,
            visitorName,
            status: "accepted",
            updatedAt: new Date(),
            ...(plate && { vehicleRegistration: plate }),
          })
          .where(eq(invitations.id, linkedInvitation.id));

        // The visit already exists if a guard admitted them before this.
        await tx
          .insert(visits)
          .values({
            invitationId: linkedInvitation.id,
            visitCode: linkedInvitation.visitCode,
            visitorId: visitorProfileId,
            residentId: linkedInvitation.residentId,
            roomId: linkedInvitation.roomId,
            hostelId: linkedInvitation.hostelId,
            status: "authorized",
          })
          .onConflictDoNothing({ target: visits.invitationId });
      }

      return { userId, visitorProfileId, visitorName };
    });
    unsaved = [];

    // Replaced photos are no longer needed, so do not keep them.
    if (details.idDocumentUrl && visitor?.idDocumentUrl) {
      await deleteUpload("id-documents", visitor.idDocumentUrl.split("/").pop()!);
    }
    if (details.photoUrl && visitor?.photoUrl) {
      await deleteUpload("visitor-photos", visitor.photoUrl.split("/").pop()!);
    }

    await recordConsent(saved.userId, POLICY_VERSION, clientIp(request.headers));

    if (linkedInvitation) {
      // Notify resident that visitor accepted their invitation
      await invitationAccepted({
        residentId: linkedInvitation.residentId,
        visitorName: saved.visitorName,
        invitationId: linkedInvitation.id,
      });
    }

    return NextResponse.json({
      success: true,
      visitorProfileId: saved.visitorProfileId,
      invitationId,
      // Tells the form that what was typed did not replace the saved details.
      detailsKept: !mayEdit,
    });
  } catch (error) {
    for (const { kind, fileName } of unsaved) await deleteUpload(kind, fileName);
    if (error instanceof UploadError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof VisitRuleError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    // Unique violation: the same email registered a moment earlier
    if (pgErrorCode(error) === "23505") {
      return NextResponse.json({ error: ACCOUNT_EXISTS }, { status: 409 });
    }
    reportError("Visitor registration error", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
