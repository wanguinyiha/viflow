"use client";

import { useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import ChangePasswordButton from "@/components/ChangePasswordButton";
import PageHeader from "@/components/ui/PageHeader";
import { useAuth } from "@/lib/context/AuthContext";
import { useRouter } from "next/navigation";

export default function ResidentSettingsPage() {
  const router = useRouter();
  const { user: profile, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(true);

  // Stop showing the loading state once the profile has resolved.
  const [syncedProfile, setSyncedProfile] = useState(profile);
  if (profile !== syncedProfile) {
    setSyncedProfile(profile);
    if (profile) setLoading(false);
  }

  if (authLoading || loading || !profile) {
    return (
      <DashboardShell role="resident" roleLabel="Resident" personName="Loading…">
        <div className="h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="resident" roleLabel="Resident" personName={profile.full_name}>
          <PageHeader title="Settings" description="Manage your account settings." />

      <div className="mt-8 max-w-lg space-y-8">
        <div>
          <h2 className="font-display text-xl text-ink">Security</h2>
          <div className="mt-4 rounded-card border border-ink/15 bg-paper-dim p-5">
            <p className="text-sm text-ink/70">Change your password. You will receive a reset link by email.</p>
            <ChangePasswordButton />
          </div>
        </div>

        <div>
          <h2 className="font-display text-xl text-ink">Account</h2>
          <div className="mt-4 rounded-card border border-ink/15 bg-paper-dim p-5">
            <p className="text-sm text-ink/70">Sign out of your account on this device.</p>
            <button
              onClick={async () => {
                const { signOut } = await import("@/lib/auth");
                await signOut();
                router.push("/login");
              }}
              className="focus-ring mt-4 rounded-card border border-red-300 px-4 py-2 text-sm text-red-700 hover:bg-red-50"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
