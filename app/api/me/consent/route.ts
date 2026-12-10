import { NextResponse } from "next/server";
import { getConsentStatus, withdrawConsent } from "@/lib/consent";
import { json } from "@/lib/api-response";
import { getSessionUser } from "@/lib/session";
import { POLICY_VERSION } from "@/lib/policy";

/** The caller's consent state for the current privacy policy version. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  return json(await getConsentStatus(user.userId, POLICY_VERSION));
}

/** Withdraw consent for the current privacy policy version. */
export async function POST() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  return json(await withdrawConsent(user.userId, POLICY_VERSION));
}
