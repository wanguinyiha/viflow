"use client";

import { useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import FormField, { Input } from "@/components/ui/FormField";
import PageHeader from "@/components/ui/PageHeader";
import { showToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/context/AuthContext";
import type { Profile } from "@/lib/types";

/** The profile page of residents and guards: their own name and phone number. */
export default function ProfilePage({ role, roleLabel }: { role: string; roleLabel: string }) {
  const { user } = useAuth();
  return (
    <DashboardShell role={role} roleLabel={roleLabel} personName={user?.full_name ?? "Loading…"}>
      <PageHeader title="Profile" description="Manage your account information." />
      {user ? (
        <ProfileForm key={user.id} user={user} />
      ) : (
        <div className="mt-8 h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      )}
    </DashboardShell>
  );
}

function ProfileForm({ user }: { user: Profile }) {
  const { refresh } = useAuth();
  const [fullName, setFullName] = useState(user.full_name);
  const [phone, setPhone] = useState(user.phone ?? "");
  const [saving, setSaving] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName, phone }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) return showToast("Your changes were not saved. Try again.", "error");
    showToast("Profile updated.");
    await refresh();
  }

  return (
    <form onSubmit={handleSave} className="mt-8 max-w-lg space-y-5">
      <FormField label="Full Name" htmlFor="name" required>
        <Input id="name" autoComplete="name" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
      </FormField>
      <FormField label="Email" htmlFor="email" helpText="Email cannot be changed.">
        <Input id="email" type="email" value={user.email} readOnly className="bg-ink/5" />
      </FormField>
      <FormField label="Phone" htmlFor="phone">
        <Input id="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+254 700 000000" />
      </FormField>
      <button type="submit" disabled={saving} className="focus-ring rounded-card bg-azure px-5 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-strong disabled:opacity-60">
        {saving ? "Saving…" : "Save Changes"}
      </button>
    </form>
  );
}
