import { NextResponse } from "next/server";
import { z } from "zod";
import { confirmEmail, sendConfirmationCode } from "@/lib/email-confirmation";
import { rateLimit } from "@/lib/rate-limit";
import { getSessionUser } from "@/lib/session";

const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/) });

const signedOut = () => NextResponse.json({ error: "Authentication required" }, { status: 401 });

/** Confirms the caller's email address with the code sent to it. */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return signedOut();
  if (!user.mustConfirmEmail) return NextResponse.json({ ok: true });

  const parsed = codeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter the 6 digits from the email." }, { status: 400 });
  }
  const result = await confirmEmail(user.userId, parsed.data.code);
  if (result === "confirmed") return NextResponse.json({ ok: true });
  const error =
    result === "wrong"
      ? "This code is not right. Check the newest email."
      : "This code no longer works. Send a new one.";
  return NextResponse.json({ error }, { status: 400 });
}

/** Sends the caller a new code. */
export async function PUT() {
  const user = await getSessionUser();
  if (!user) return signedOut();
  if (!user.mustConfirmEmail) return NextResponse.json({ ok: true });

  const limit = await rateLimit(`email-code:${user.userId}`, 5, 60 * 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many codes were sent. Please try again in an hour." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  if (!(await sendConfirmationCode({ id: user.userId, email: user.email }))) {
    return NextResponse.json({ error: "The email could not be sent." }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
