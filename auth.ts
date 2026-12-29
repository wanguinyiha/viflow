import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import { checkLogin } from "@/lib/login";
import { passwordVersion } from "@/lib/password-version";
import type { UserRole } from "@/lib/types";

const credentialsSchema = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(200),
});

/** Lets the login page say why, instead of "wrong password". */
class TooManyLogins extends CredentialsSignin {
  code = "too_many";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 7 },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (credentials) => {
        const parsed = credentialsSchema.safeParse(credentials);
        if (!parsed.success) return null;

        const profile = await checkLogin(parsed.data.email, parsed.data.password);
        if (!profile) return null;
        if (profile === "limited") throw new TooManyLogins();

        return {
          id: profile.id,
          email: profile.email,
          name: profile.fullName,
          role: profile.role as UserRole,
          passwordVersion: passwordVersion(profile.passwordChangedAt),
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.passwordVersion = user.passwordVersion;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as UserRole;
        session.user.passwordVersion = (token.passwordVersion as number | undefined) ?? 0;
      }
      return session;
    },
  },
});
