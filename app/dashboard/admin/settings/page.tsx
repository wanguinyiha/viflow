"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import DashboardShell from "@/components/DashboardShell";
import ChangePasswordButton from "@/components/ChangePasswordButton";
import CurfewSetting from "@/components/CurfewSetting";
import IdPhotoSetting from "@/components/IdPhotoSetting";
import PageHeader from "@/components/ui/PageHeader";
import { useAuth } from "@/lib/context/AuthContext";
import { signOut } from "@/lib/auth";
import { fetchJson } from "@/lib/fetch-json";
import { useLoadError } from "@/lib/use-load-error";
import { MAX_ACTIVE_VISITS } from "@/lib/visit-window";

interface Settings {
  id_photo_days: number;
  curfew: string | null;
}

export default function AdminSettingsPage() {
  const { user: profile, loading: authLoading } = useAuth();
  const router = useRouter();
  const showLoadError = useLoadError();
  const [totalRooms, setTotalRooms] = useState<number | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (authLoading || !profile) return;
    async function load() {
      const [stats, settings] = await Promise.all([
        fetchJson<{ totalRooms: number }>("/api/admin/data?type=stats"),
        fetchJson<Settings>("/api/admin/settings"),
      ]);
      setTotalRooms(stats.totalRooms);
      setSettings(settings);
      setLoading(false);
    }
    load().catch(showLoadError);
  }, [authLoading, profile, showLoadError]);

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
          <p className="mt-1 text-sm text-ink/65">Read-only overview of the system configuration.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-card border border-ink/15 bg-paper-dim p-5">
              <p className="font-mono text-2xl text-ink">{MAX_ACTIVE_VISITS}</p>
              <p className="mt-1 text-sm text-ink/65">Active Visitor Limit</p>
              <p className="mt-1 text-xs text-ink/65">Per resident, checked when inviting and at the gate</p>
            </div>
            <div className="rounded-card border border-ink/15 bg-paper-dim p-5">
              <p className="font-mono text-2xl text-ink">{totalRooms}</p>
              <p className="mt-1 text-sm text-ink/65">Room Count</p>
            </div>
          </div>
        </section>

        <section>
          <h2 className="font-display text-xl text-ink">Curfew</h2>
          <div className="mt-4">
            {settings && <CurfewSetting initialCurfew={settings.curfew} />}
          </div>
        </section>

        <section>
          <h2 className="font-display text-xl text-ink">Privacy</h2>
          <div className="mt-4">
            {settings && <IdPhotoSetting initialDays={settings.id_photo_days} />}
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

            <div className="rounded-card border border-danger/40 bg-danger/5 p-5">
              <p className="text-sm text-danger">Sign out of your admin account.</p>
              <button
                onClick={handleSignOut}
                disabled={signingOut}
                className="focus-ring mt-4 rounded-card border border-red-300 px-4 py-2 text-sm text-danger hover:bg-danger/10 disabled:opacity-50"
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
