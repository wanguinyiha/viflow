import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { pgErrorCode } from "@/lib/api-response";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import { reportError } from "@/lib/report-error";

const provisionSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(8).max(200),
  fullName: z.string().trim().min(2).max(120),
  role: z.enum(["guard", "admin"]),
});

export async function POST(request: Request) {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;
  if (!auth.hostelId) {
    return NextResponse.json({ error: "Your account is not linked to a hostel" }, { status: 403 });
  }

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = provisionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const { email, password, fullName, role } = parsed.data;

    const [existing] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(sql`lower(${profiles.email}) = lower(${email})`)
      .limit(1);

    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 400 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const [profile] = await db
      .insert(profiles)
      .values({
        fullName,
        email,
        passwordHash,
        role,
        hostelId: auth.hostelId,
        // The admin vouches for the address.
        emailVerifiedAt: new Date(),
      })
      .returning({ id: profiles.id });

    return NextResponse.json({ user: { id: profile.id, email } }, { status: 201 });
  } catch (error) {
    if (pgErrorCode(error) === "23505") {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 400 }
      );
    }
    reportError("Provision error", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
