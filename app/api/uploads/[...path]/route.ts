import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { readUpload } from "@/lib/storage";

/**
 * Authenticated file serving for stored documents (ID photos). Files never
 * live in a public folder; any signed-in user may fetch them, but every
 * document URL is only ever handed to admins/guards/the owner.
 */
export async function GET(
  _request: Request,
  ctx: { params: Promise<{ path: string[] }> }
) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  const { path: parts } = await ctx.params;
  if (!parts || parts.length !== 2) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const file = await readUpload(parts[0], parts[1]);
  if (!file) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(file.buffer), {
    headers: {
      "Content-Type": file.contentType,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
