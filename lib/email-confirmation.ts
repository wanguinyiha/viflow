import crypto from "node:crypto";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { emailCodes, profiles } from "@/lib/db/schema";
import { sendConfirmationEmail } from "@/lib/email";

/**
 * New accounts prove that they own their email address by typing a code sent to
 * it. A code, not a link: with a link, someone could sign up with your address
 * and their own password, and your click would open the account for them.
 */
const CODE_LIFETIME_MS = 30 * 60 * 1000;
const MAX_ATTEMPTS = 5;

/** Keyed, because a plain hash of six digits is guessed in a moment. */
function hashCode(userId: string, code: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return crypto.createHmac("sha256", secret).update(`${userId}:${code}`).digest("hex");
}

/** Emails a new code, which replaces the previous one. Returns whether it was sent. */
export async function sendConfirmationCode(user: { id: string; email: string }): Promise<boolean> {
  const code = String(crypto.randomInt(1_000_000)).padStart(6, "0");
  const fresh = {
    codeHash: hashCode(user.id, code),
    expiresAt: new Date(Date.now() + CODE_LIFETIME_MS),
    attempts: 0,
  };
  await db
    .insert(emailCodes)
    .values({ userId: user.id, ...fresh })
    .onConflictDoUpdate({ target: emailCodes.userId, set: fresh });

  const { error } = await sendConfirmationEmail(user.email, code);
  if (error && process.env.NODE_ENV === "development") {
    console.info(`[email-confirmation] development code: ${code}`);
  }
  return !error;
}

export async function confirmEmail(
  userId: string,
  code: string
): Promise<"confirmed" | "wrong" | "expired"> {
  return db.transaction(async (tx) => {
    // Counting the attempt first means parallel guesses cannot exceed the limit.
    const [stored] = await tx
      .update(emailCodes)
      .set({ attempts: sql`${emailCodes.attempts} + 1` })
      .where(
        and(
          eq(emailCodes.userId, userId),
          gt(emailCodes.expiresAt, new Date()),
          lt(emailCodes.attempts, MAX_ATTEMPTS)
        )
      )
      .returning({ codeHash: emailCodes.codeHash });
    if (!stored) return "expired";

    const typed = Buffer.from(hashCode(userId, code));
    if (!crypto.timingSafeEqual(typed, Buffer.from(stored.codeHash))) return "wrong";

    await tx.update(profiles).set({ emailVerifiedAt: new Date() }).where(eq(profiles.id, userId));
    await tx.delete(emailCodes).where(eq(emailCodes.userId, userId));
    return "confirmed";
  });
}
