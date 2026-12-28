import { NextResponse, type NextRequest } from "next/server";
import { clientIp, ipGroup } from "./lib/client-ip";

/**
 * Brute-force / abuse brake on the endpoints where repeated POSTs hurt most.
 * Limits are per IP + path; 429s carry a Retry-After header.
 */
const RATE_RULES: Record<string, { limit: number; windowMs: number }> = {
  // Credential stuffing: 40 attempts / 5 min per IP
  "/api/auth/callback/credentials": { limit: 40, windowMs: 5 * 60_000 },
  // Signup spam: 30 / 5 min
  "/api/auth/register": { limit: 30, windowMs: 5 * 60_000 },
  // Reset-link hammering (and mailbox flooding): 5 / 10 min
  "/api/auth/forgot-password": { limit: 5, windowMs: 10 * 60_000 },
  "/api/auth/reset-password": { limit: 10, windowMs: 10 * 60_000 },
  // Public registration incl. server-side ID OCR (CPU heavy): 20 / 5 min
  "/api/visitor/register": { limit: 20, windowMs: 5 * 60_000 },
};

async function applyRateLimit(request: NextRequest): Promise<NextResponse | null> {
  if (request.method !== "POST") return null;

  const rule = RATE_RULES[request.nextUrl.pathname];
  if (!rule) return null;

  const { rateLimit } = await import("./lib/rate-limit");
  const result = await rateLimit(
    `${request.nextUrl.pathname}:${ipGroup(clientIp(request.headers))}`,
    rule.limit,
    rule.windowMs
  );

  if (!result.ok) {
    return NextResponse.json(
      { error: "Too many requests. Please try again shortly." },
      {
        status: 429,
        headers: { "Retry-After": String(result.retryAfterSeconds) },
      }
    );
  }
  return null;
}

export async function proxy(request: NextRequest) {
  // Cheap check first — never hash a session for a request we're about to drop
  const limited = await applyRateLimit(request);
  if (limited) return limited;

  const pathname = request.nextUrl.pathname;

  // Allow API routes, static files, images
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/favicon")
  ) {
    return NextResponse.next({ request: { headers: request.headers } });
  }

  // /reset-password is not listed: its emailed link must also open while logged in.
  const authRoutes = ["/login", "/signup", "/forgot-password"];
  const isProtectedRoute =
    pathname === "/dashboard" || pathname.startsWith("/dashboard/");

  // Public pages never need the caller — skip the session hash and the
  // profile round-trip so marketing/static routes stay cheap.
  if (!isProtectedRoute && !authRoutes.includes(pathname)) {
    return NextResponse.next({ request: { headers: request.headers } });
  }

  // Node.js runtime (Next 16 default) — session + profile lookup are safe here.
  // getSessionUser() re-reads the profile so role changes apply immediately.
  // Imported lazily so public routes never load the auth/drizzle module graph.
  const { getSessionUser } = await import("./lib/session");
  const user = await getSessionUser();

  if (authRoutes.includes(pathname)) {
    if (user) {
      return NextResponse.redirect(
        new URL(`/dashboard/${user.role}`, request.url)
      );
    }
    return NextResponse.next({ request: { headers: request.headers } });
  }

  if (!isProtectedRoute) {
    return NextResponse.next({ request: { headers: request.headers } });
  }

  if (!user) {
    const redirectUrl = new URL("/login", request.url);
    redirectUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(redirectUrl);
  }

  // If accessing /dashboard without role, redirect to role-specific dashboard
  if (pathname === "/dashboard") {
    return NextResponse.redirect(
      new URL(`/dashboard/${user.role}`, request.url)
    );
  }

  // Role-based access control for dashboard sections
  if (pathname.startsWith("/dashboard/")) {
    const pathRole = pathname.split("/")[2];

    if (pathRole !== user.role) {
      return NextResponse.redirect(
        new URL(`/dashboard/${user.role}`, request.url)
      );
    }
  }

  return NextResponse.next({ request: { headers: request.headers } });
}

export const config = {
  matcher: [
    // Static assets never need rate limiting or a session check — excluding
    // them here (manifest, sw, images, icons, fonts) keeps the proxy off the
    // critical path of every page load.
    "/((?!api|_next/static|_next/image|_next/data|favicon.ico|manifest.webmanifest|sw.js|images/|icon-|apple-touch-icon|.*\\.(?:png|jpg|jpeg|svg|ico|webmanifest|woff2?|css|js)$).*)",
    "/api/auth/callback/credentials",
    "/api/auth/register",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    "/api/visitor/register",
  ],
};
