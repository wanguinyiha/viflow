"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { Profile } from "@/lib/types";

interface AuthContextType {
  user: Profile | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  refresh: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

/**
 * Loads the signed-in user's profile from /api/me (Auth.js session cookie).
 * Keeps the exact `{ user: Profile | null, loading }` contract every
 * dashboard page already depends on.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  // Fetch only — no state updates, so the effect below can call it freely.
  const fetchProfile = useCallback(async (): Promise<Profile | null> => {
    try {
      const res = await fetch("/api/me", { cache: "no-store" });
      return res.ok ? ((await res.json()) as Profile) : null;
    } catch {
      return null;
    }
  }, []);

  const refresh = useCallback(async () => {
    setUser(await fetchProfile());
    setLoading(false);
  }, [fetchProfile]);

  // State updates happen inside promise callbacks (after the await), never
  // synchronously during the effect body.
  useEffect(() => {
    let active = true;
    fetchProfile()
      .then((profile) => {
        if (active) setUser(profile);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchProfile]);

  return (
    <AuthContext.Provider value={{ user, loading, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}
