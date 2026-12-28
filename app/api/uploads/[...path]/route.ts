import { NextResponse } from "next/server";
import { and, eq, or } from "drizzle-orm";
import { requireUser } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { auditLogs, visitorProfiles } from "@/lib/db/schema";
import { readUpload } from "@/lib/storage";
import { visitorScope } from "@/lib/tenant-scopes";

const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });

/**
 * Serves stored ID photos to two people only: the visitor it belongs to, and
 * an admin of a hostel that visitor has been invited to. Everyone else gets
 * the same 404 as for a missing file. Every admin view is audited.
 */
export async function GET(
  _request: Request,
  ctx: { params: Promise<{ path: string[] }> }
) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  const { path: parts } = await ctx.params;
  if (!parts || parts.length !== 2) return notFound();
  const [kind, fileName] = parts;

  const [owner] = await db
    .select({ visitorId: visitorProfiles.id, userId: visitorProfiles.userId })
    .from(visitorProfiles)
    .where(
      and(
        eq(visitorProfiles.idDocumentUrl, `/api/uploads/${kind}/${fileName}`),
        or(
          eq(visitorProfiles.userId, auth.userId),
          auth.role === "admin" ? visitorScope(auth.hostelId) : undefined
        )
      )
    )
    .limit(1);
  if (!owner) return notFound();

  const file = await readUpload(kind, fileName);
  if (!file) return notFound();

  if (owner.userId !== auth.userId) {
    await db.insert(auditLogs).values({
      userId: auth.userId,
      action: "id_document_viewed",
      entityType: "visitor_profile",
      entityId: owner.visitorId,
      hostelId: auth.hostelId,
    });
  }

  return new NextResponse(new Uint8Array(file.buffer), {
    headers: {
      "Content-Type": file.contentType,
      // Never keep an ID photo in the cache of a shared computer.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
