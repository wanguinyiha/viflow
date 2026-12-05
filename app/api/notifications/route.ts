import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
import { notifications } from "@/lib/db/schema";

export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  const userId = req.nextUrl.searchParams.get("userId");
  if (!userId) {
    return NextResponse.json({ error: "userId required" }, { status: 400 });
  }

  if (auth.role !== "admin" && userId !== auth.userId) {
    return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
  }

  const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? 50);
  const limit = Math.min(Math.max(Number.isFinite(limitParam) ? limitParam : 50, 1), 100);

  const [data, unread] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(limit),
    db
      .select({ value: sql<number>`count(*)::int` })
      .from(notifications)
      .where(
        and(eq(notifications.userId, userId), eq(notifications.read, false))
      ),
  ]);

  return json({ data, unread_count: unread[0]?.value ?? 0 });
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(["guard", "resident", "admin"]);
  if (!auth.ok) return auth.response;

  const body = await req.json();
  const { userId, title, message, type, kind, entityType, entityId, link } = body as {
    userId: string;
    title: string;
    message: string;
    type: string;
    kind?: string;
    entityType?: string;
    entityId?: string;
    link?: string;
  };

  if (!userId || !title || !message) {
    return NextResponse.json({ error: "userId, title, and message required" }, { status: 400 });
  }

  if (auth.role !== "admin" && auth.role !== "guard" && userId !== auth.userId) {
    return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
  }

  await db.insert(notifications).values({
    userId,
    title,
    message,
    type: type ?? "general",
    kind: kind ?? "notification",
    entityType: entityType ?? null,
    entityId: entityId ?? null,
    link: link ?? null,
  });

  return NextResponse.json({ success: true });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  const body = await req.json();
  const { ids, userId } = body as { ids?: string[]; userId?: string };

  if (!userId) {
    return NextResponse.json({ error: "userId required" }, { status: 400 });
  }

  if (auth.role !== "admin" && userId !== auth.userId) {
    return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
  }

  const conditions = [eq(notifications.userId, userId)];

  if (ids && ids.length > 0) {
    conditions.push(inArray(notifications.id, ids));
  } else {
    conditions.push(eq(notifications.read, false));
  }

  await db
    .update(notifications)
    .set({ read: true })
    .where(and(...conditions));

  return NextResponse.json({ success: true });
}
