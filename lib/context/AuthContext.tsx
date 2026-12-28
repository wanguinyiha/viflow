"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
 * Loads the signed-in user's profile. The dashboard layout (server) seeds it
 * with `initialProfile` so the first render already has the user — no
 * /api/me round-trip before content can paint. Falls back to fetching
 * /api/me when no seed is provided, and `refresh()` re-fetches on demand
 * (e.g. after a profile edit). Keeps the exact `{ user, loading }` contract
 * every dashboard page already depends on.
 */
export function AuthProvider({
  children,
  initialProfile,
}: {
  children: ReactNode;
  initialProfile?: Profile | null;
}) {
  const seeded = initialProfile !== undefined;
  const [user, setUser] = useState<Profile | null>(seeded ? initialProfile : null);
  const [loading, setLoading] = useState(!seeded);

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

  // Unseeded mounts fetch once; seeded mounts are already up to date.
  useEffect(() => {
    if (seeded) return;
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
  }, [seeded, fetchProfile]);

  const value = useMemo(
    () => ({ user, loading, refresh }),
    [user, loading, refresh]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
