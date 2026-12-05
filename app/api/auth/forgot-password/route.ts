import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { passwordResetTokens, profiles } from "@/lib/db/schema";
import { sendPasswordResetEmail } from "@/lib/email";

const schema = z.object({ email: z.email().max(254) });

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }

  const email = parsed.data.email;

  const [profile] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(sql`lower(${profiles.email}) = lower(${email})`)
    .limit(1);

  // Always answer the same way — never reveal whether an account exists
  if (profile) {
    const token = crypto.randomBytes(32).toString("base64url");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

    await db.insert(passwordResetTokens).values({
      userId: profile.id,
      tokenHash,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
    });

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
    const resetUrl = `${appUrl}/reset-password?token=${token}`;
    const { error } = await sendPasswordResetEmail(email, resetUrl);

    // SMTP not configured: surface the link in server logs so local dev works
    if (error) {
      console.info(`[password-reset] link for ${email}: ${resetUrl}`);
    }
  }

  return NextResponse.json({ ok: true });
}
