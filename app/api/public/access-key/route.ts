import { json } from "@/lib/api-response";

export const dynamic = "force-dynamic";

/**
 * Public verification key for offline access-code checks. Public by
 * design: guards' browsers need it to verify signed snapshots without
 * a server round-trip.
 */
export async function GET() {
  const publicKey = process.env.ACCESS_CODE_PUBLIC_KEY;
  if (!publicKey) {
    return json({ error: "Access codes not configured" }, { status: 503 });
  }
  return json({ public_key: publicKey });
}
