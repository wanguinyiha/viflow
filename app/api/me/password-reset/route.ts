import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { sendPasswordReset } from "@/lib/password-reset";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Emails the signed-in user a reset link. Unlike the public forgot-password
 * route there is no account to hide here, so failures are reported.
 */
export async function POST() {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  const limit = await rateLimit(`password-reset:${auth.userId}`, 5, 10 * 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many requests. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  if (!(await sendPasswordReset({ id: auth.userId, email: auth.email }))) {
    return NextResponse.json({ error: "The reset email could not be sent." }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
