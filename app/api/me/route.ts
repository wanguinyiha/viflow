import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import { getMeProfile, getSessionUser } from "@/lib/session";

/**
 * The caller's own profile in the snake_case shape the dashboard pages
 * already consume. password_hash is never selected — zero-leakage by design.
 * Served from the request-scoped profile cache (one query shared with the
 * dashboard layout and proxy).
 */
export async function GET() {
  const profile = await getMeProfile();
  if (!profile) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  return NextResponse.json({
    id: profile.id,
    full_name: profile.full_name,
    email: profile.email,
    phone: profile.phone,
    role: profile.role,
    created_at: profile.created_at,
    updated_at: profile.updated_at,
  });
}

/** Update the caller's own name/phone (guard + resident profile pages). */
export async function PATCH(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: { fullName?: string; phone?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const updates: Partial<typeof profiles.$inferInsert> = {};
  if (typeof body.fullName === "string" && body.fullName.trim()) {
    updates.fullName = body.fullName.trim();
  }
  if (typeof body.phone === "string") {
    updates.phone = body.phone.trim() || null;
  }
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  await db.update(profiles).set(updates).where(eq(profiles.id, user.userId));
  return NextResponse.json({ success: true });
}
