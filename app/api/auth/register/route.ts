import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { pgErrorCode } from "@/lib/api-response";
import { clientIp } from "@/lib/client-ip";
import { recordConsent } from "@/lib/consent";
import { db } from "@/lib/db";
import { profiles, visitorProfiles } from "@/lib/db/schema";
import { emailConfigured } from "@/lib/email-config";
import { sendConfirmationCode } from "@/lib/email-confirmation";
import { limitByAddress } from "@/lib/limit-by-address";
import { POLICY_VERSION } from "@/lib/policy";
import { reportError } from "@/lib/report-error";

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.email().max(254),
  password: z.string().min(8).max(200),
  role: z.enum(["visitor", "resident"]).default("visitor"),
  consent: z.boolean(),
});

export async function POST(request: Request) {
  const refusal = await limitByAddress(request, "signup");
  if (refusal) return refusal;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check your name, email and password (min 8 characters)." },
      { status: 400 }
    );
  }

  const { fullName, email, password, role, consent } = parsed.data;

  // DPA: no account without an accepted privacy policy.
  if (!consent) {
    return NextResponse.json(
      { error: "Please accept the Privacy Policy to continue." },
      { status: 400 }
    );
  }

  const [existing] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(sql`lower(${profiles.email}) = lower(${email})`)
    .limit(1);

  if (existing) {
    return NextResponse.json(
      { error: "An account with this email already exists." },
      { status: 409 }
    );
  }

  const passwordHash = await bcrypt.hash(password, 10);

  let userId: string;
  try {
    const [profile] = await db
      .insert(profiles)
      .values({ fullName, email, passwordHash, role })
      .returning({ id: profiles.id });
    userId = profile.id;

    if (role === "visitor") {
      await db
        .insert(visitorProfiles)
        .values({ userId: profile.id, fullName, email });
    }

    await recordConsent(profile.id, POLICY_VERSION, clientIp(request.headers));
  } catch (err) {
    // Unique violation (email registered between our check and the insert)
    if (pgErrorCode(err) === "23505") {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }
    throw err;
  }

  // The account exists either way; a code that failed can be sent again later.
  if (emailConfigured()) {
    await sendConfirmationCode({ id: userId, email }).catch((error) =>
      reportError("Confirmation code failed", error)
    );
  }

  return NextResponse.json({ ok: true }, { status: 201 });
}
