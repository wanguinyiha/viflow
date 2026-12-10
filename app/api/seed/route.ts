import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { seedDemo } from "@/lib/seed";

export async function POST() {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;

  if (process.env.NODE_ENV === "production" && process.env.ALLOW_SEED !== "true") {
    return NextResponse.json(
      { error: "Seeding is disabled in this environment" },
      { status: 403 }
    );
  }

  const log = await seedDemo(db);
  return NextResponse.json({ success: true, log });
}
