import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import { passwordVersion } from "@/lib/password-version";
import type { UserRole } from "@/lib/types";

const credentialsSchema = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(200),
});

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

        const { email, password } = parsed.data;
        const [profile] = await db
          .select()
          .from(profiles)
          .where(sql`lower(${profiles.email}) = lower(${email})`)
          .limit(1);

        if (!profile?.passwordHash) return null;

        const valid = await bcrypt.compare(password, profile.passwordHash);
        if (!valid || profile.deactivatedAt) return null;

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
