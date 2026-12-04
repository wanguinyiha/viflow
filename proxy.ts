import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "./lib/session";

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // Allow API routes, static files, images
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/favicon")
  ) {
    return NextResponse.next({ request: { headers: request.headers } });
  }

  // Node.js runtime (Next 16 default) — session + profile lookup are safe here.
  // getSessionUser() re-reads the profile so role changes apply immediately.
  const user = await getSessionUser();

  const protectedRoutes = ["/dashboard"];
  const isProtectedRoute = protectedRoutes.some(
    (route) => pathname === route || pathname.startsWith(route + "/")
  );

  const authRoutes = ["/login", "/signup", "/forgot-password", "/reset-password"];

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
  matcher: ["/((?!api|_next/static|_next/image|_next/data|favicon.ico).*)"],
};
