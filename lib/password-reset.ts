import crypto from "node:crypto";
import { db } from "@/lib/db";
import { passwordResetTokens } from "@/lib/db/schema";
import { sendPasswordResetEmail } from "@/lib/email";

const LINK_LIFETIME_MS = 60 * 60 * 1000;

/**
 * Creates a single-use reset link and emails it. Returns whether the email was
 * sent. The link is as powerful as a password, so it is only ever printed to
 * the terminal in local development, never in production logs.
 */
export async function sendPasswordReset(user: { id: string; email: string }): Promise<boolean> {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.insert(passwordResetTokens).values({
    userId: user.id,
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
    expiresAt: new Date(Date.now() + LINK_LIFETIME_MS),
  });

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const resetUrl = `${appUrl}/reset-password?token=${token}`;
  const { error } = await sendPasswordResetEmail(user.email, resetUrl);

  if (error && process.env.NODE_ENV === "development") {
    console.info(`[password-reset] development link: ${resetUrl}`);
  }
  return !error;
}
