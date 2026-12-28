"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import DashboardShell from "@/components/DashboardShell";
import ChangePasswordButton from "@/components/ChangePasswordButton";
import PageHeader from "@/components/ui/PageHeader";
import { useAuth } from "@/lib/context/AuthContext";
import { signOut } from "@/lib/auth";
import { fetchJson } from "@/lib/fetch-json";
import { MAX_ACTIVE_VISITS } from "@/lib/visit-window";

export default function AdminSettingsPage() {
  const { user: profile, loading: authLoading } = useAuth();
  const router = useRouter();
  const [totalRooms, setTotalRooms] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (authLoading || !profile) return;
    async function load() {
      try {
        const stats = await fetchJson<{ totalRooms: number }>("/api/admin/data?type=stats");
        setTotalRooms(stats.totalRooms);
      } catch {
        // Shown as unavailable below.
      }
      setLoading(false);
    }
    load();
  }, [authLoading, profile]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      router.push("/login");
    } catch {
      router.push("/login");
    }
  }

  if (authLoading || loading || !profile) {
    return (
      <DashboardShell role="admin" roleLabel="Administrator" personName="Loading...">
        <div className="h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="admin" roleLabel="Administrator" personName={profile.full_name}>
      <PageHeader title="Settings" description="System and account settings." />

      <div className="mt-8 max-w-2xl space-y-10">
        {/* System Information */}
        <section>
          <h2 className="font-display text-xl text-ink">System Information</h2>
          <p className="mt-1 text-sm text-ink/50">Read-only overview of the system configuration.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-card border border-ink/15 bg-paper-dim p-5">
              <p className="font-mono text-2xl text-ink">{MAX_ACTIVE_VISITS}</p>
              <p className="mt-1 text-sm text-ink/60">Active Visitor Limit</p>
              <p className="mt-1 text-xs text-ink/40">Per resident, checked when inviting and at the gate</p>
            </div>
            <div className="rounded-card border border-ink/15 bg-paper-dim p-5">
              <p className="font-mono text-2xl text-ink">{totalRooms ?? "—"}</p>
              <p className="mt-1 text-sm text-ink/60">Room Count</p>
              {totalRooms === null && (
                <p className="mt-1 text-xs text-red-700">Could not be loaded</p>
              )}
            </div>
          </div>
        </section>

        {/* Account */}
        <section>
          <h2 className="font-display text-xl text-ink">Account</h2>
          <div className="mt-4 space-y-3">
            <div className="rounded-card border border-ink/15 bg-paper-dim p-5">
              <p className="text-sm text-ink/70">Change your account password. You will receive a reset link by email.</p>
              <ChangePasswordButton />
            </div>

            <div className="rounded-card border border-red-200 bg-red-50/50 p-5">
              <p className="text-sm text-red-800">Sign out of your admin account.</p>
              <button
                onClick={handleSignOut}
                disabled={signingOut}
                className="focus-ring mt-4 rounded-card border border-red-300 px-4 py-2 text-sm text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                {signingOut ? "Signing out..." : "Sign Out"}
              </button>
            </div>
          </div>
        </section>
      </div>
    </DashboardShell>
  );
}
