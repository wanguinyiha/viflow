import { NextResponse } from "next/server";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { passwordResetTokens, profiles } from "@/lib/db/schema";
import { limitByAddress } from "@/lib/limit-by-address";
import { forgetLoginFailures } from "@/lib/login";

const schema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(8).max(200),
});

export async function POST(request: Request) {
  const refusal = await limitByAddress(request, "reset-password");
  if (refusal) return refusal;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters." },
      { status: 400 }
    );
  }

  const { token, password } = parsed.data;
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

  const passwordHash = await bcrypt.hash(password, 10);

  const email = await db.transaction(async (tx) => {
    // Using up the link and checking it is one step, so it cannot work twice.
    const [used] = await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordResetTokens.tokenHash, tokenHash),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, new Date())
        )
      )
      .returning({ userId: passwordResetTokens.userId });
    if (!used) return null;

    // passwordChangedAt logs out every device that used the old password.
    const [owner] = await tx
      .update(profiles)
      .set({
        passwordHash,
        passwordChangedAt: new Date(),
        // The link came by email, which proves the address too.
        emailVerifiedAt: sql`coalesce(${profiles.emailVerifiedAt}, now())`,
      })
      .where(eq(profiles.id, used.userId))
      .returning({ email: profiles.email });

    // Other links still sitting in the mailbox stop working too.
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(
        and(eq(passwordResetTokens.userId, used.userId), isNull(passwordResetTokens.usedAt))
      );
    return owner.email;
  });

  if (!email) {
    return NextResponse.json(
      { error: "This reset link is invalid or has expired." },
      { status: 400 }
    );
  }

  // Wrong guesses by others must not keep the owner out now.
  await forgetLoginFailures(email);
  return NextResponse.json({ ok: true });
}
