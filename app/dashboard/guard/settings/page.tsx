"use client";

import DashboardShell from "@/components/DashboardShell";
import ChangePasswordButton from "@/components/ChangePasswordButton";
import PageHeader from "@/components/ui/PageHeader";
import { useAuth } from "@/lib/context/AuthContext";
import {useRouter} from "next/navigation";

export default function GuardSettingsPage() {
  const { user: profile, loading: authLoading } = useAuth();
  const router = useRouter();

  if (authLoading || !profile) {
    return (
      <DashboardShell role="guard" roleLabel="Guard" personName="Loading…">
        <div className="h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="guard" roleLabel="Guard" personName={profile.full_name}>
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
            <button
              onClick={async () => {
                const { signOut } = await import("@/lib/auth");
                await signOut();
                router.push("/login");
              }}
              className="focus-ring rounded-card border border-red-300 px-4 py-2 text-sm text-danger hover:bg-danger/10"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
