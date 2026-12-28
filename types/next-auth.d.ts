import type { DefaultSession } from "next-auth";
import type { UserRole } from "@/lib/types";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: UserRole;
      passwordVersion: number;
    } & DefaultSession["user"];
  }

  interface User {
    id: string;
    role: UserRole;
    passwordVersion: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: UserRole;
    /** Missing in sessions created before this field existed. */
    passwordVersion?: number;
  }
}
