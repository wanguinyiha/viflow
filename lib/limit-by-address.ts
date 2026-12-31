import { NextResponse } from "next/server";
import { clientIp, ipGroup } from "@/lib/client-ip";
import { rateLimit } from "@/lib/rate-limit";

const MINUTE = 60_000;

/** How often one address may call the routes where repeated calls hurt most. */
const LIMITS = {
  // Guessing passwords
  login: { limit: 40, windowMs: 5 * MINUTE },
  // Signup spam
  signup: { limit: 30, windowMs: 5 * MINUTE },
  // Reset links also fill someone's mailbox
  "forgot-password": { limit: 5, windowMs: 10 * MINUTE },
  "reset-password": { limit: 10, windowMs: 10 * MINUTE },
  // Reading the ID photo takes much processor time
  "visitor-registration": { limit: 20, windowMs: 5 * MINUTE },
};

/** Counts this call; returns the refusal to send when there were too many. */
export async function limitByAddress(
  request: Request,
  name: keyof typeof LIMITS
): Promise<NextResponse | null> {
  const { limit, windowMs } = LIMITS[name];
  const key = `${name}:${ipGroup(clientIp(request.headers))}`;
  const result = await rateLimit(key, limit, windowMs);
  if (result.ok) return null;
  return NextResponse.json(
    { error: "Too many requests. Please try again shortly." },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } }
  );
}
