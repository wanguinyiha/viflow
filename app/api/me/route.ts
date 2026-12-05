import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import { getSessionUser } from "@/lib/session";

/**
 * The caller's own profile in the snake_case shape the dashboard pages
 * already consume. password_hash is never selected — zero-leakage by design.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const [profile] = await db
    .select({
      id: profiles.id,
      full_name: profiles.fullName,
      email: profiles.email,
      phone: profiles.phone,
      role: profiles.role,
      created_at: profiles.createdAt,
      updated_at: profiles.updatedAt,
    })
    .from(profiles)
    .where(eq(profiles.id, user.userId))
    .limit(1);

  if (!profile) {
    return NextResponse.json({ error: "Profile not found" }, { status: 401 });
  }

  return NextResponse.json(profile);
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
