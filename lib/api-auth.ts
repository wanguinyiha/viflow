import { NextResponse } from "next/server";
import { getSessionUser } from "./session";
import type { UserRole } from "./types";

export type AuthOk = {
  ok: true;
  userId: string;
  role: UserRole;
  fullName: string;
  email: string;
  hostelId: string | null;
};
export type AuthError = { ok: false; response: NextResponse };
export type AuthResult = AuthOk | AuthError;

function deny(status: number, error: string): AuthError {
  return { ok: false, response: NextResponse.json({ error }, { status }) };
}

/**
 * Route-handler guard. Resolves the caller from the Auth.js session cookie and
 * re-reads their profile from Postgres. Fails closed: no session -> 401,
 * email not confirmed or role not in `roles` -> 403, unexpected error -> 500.
 */
export async function requireUser(roles?: UserRole[]): Promise<AuthResult> {
  try {
    const user = await getSessionUser();

    if (!user) {
      return deny(401, "Authentication required");
    }

    if (user.mustConfirmEmail) {
      return deny(403, "Confirm your email address first");
    }

    if (roles && !roles.includes(user.role)) {
      return deny(403, "Insufficient permissions");
    }

    return {
      ok: true,
      userId: user.userId,
      role: user.role,
      fullName: user.fullName,
      email: user.email,
      hostelId: user.hostelId,
    };
  } catch {
    return deny(500, "Server configuration error");
  }
}
