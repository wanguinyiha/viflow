import { NextResponse } from "next/server";
import { and, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import { limitByAddress } from "@/lib/limit-by-address";
import { sendPasswordReset } from "@/lib/password-reset";
import { rateLimit } from "@/lib/rate-limit";

const schema = z.object({ email: z.email().max(254) });

export async function POST(request: Request) {
  const refusal = await limitByAddress(request, "forgot-password");
  if (refusal) return refusal;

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
    .select({ id: profiles.id, email: profiles.email })
    .from(profiles)
    .where(and(sql`lower(${profiles.email}) = lower(${email})`, isNull(profiles.deactivatedAt)))
    .limit(1);

  // Always answer the same way — never reveal whether an account exists, nor
  // that its mailbox already got enough links.
  if (profile && (await rateLimit(`reset-email:${profile.id}`, 5, 60 * 60_000)).ok) {
    await sendPasswordReset(profile);
  }

  return NextResponse.json({ ok: true });
}
