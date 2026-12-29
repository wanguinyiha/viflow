"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import FormField, { Input, Textarea } from "@/components/ui/FormField";
import PageHeader from "@/components/ui/PageHeader";
import { showToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import { formatDate } from "@/lib/hostel-time";
import { useLoadError } from "@/lib/use-load-error";

interface Entry {
  id: string;
  full_name: string;
  id_number: string | null;
  email: string | null;
  phone: string | null;
  plate: string | null;
  reason: string;
  created_at: string;
}

const EMPTY = { fullName: "", idNumber: "", email: "", phone: "", plate: "", reason: "" };

const fetchEntries = async () =>
  (await fetchJson<{ entries: Entry[] }>("/api/admin/watchlist")).entries;

/** Sends a change; returns an error message, or null when it was saved. */
async function change(url: string, init: RequestInit): Promise<string | null> {
  try {
    const res = await fetch(url, init);
    if (res.ok) return null;
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return body?.error ?? "The change could not be saved. Try again.";
  } catch {
    return "No connection. The change was not saved.";
  }
}

export default function WatchlistPage() {
  const { user: profile } = useAuth();
  const showLoadError = useLoadError();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Entry | null>(null);

  useEffect(() => {
    fetchEntries().then(setEntries, showLoadError);
  }, [showLoadError]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const error = await change("/api/admin/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    setSaving(false);
    if (error) {
      showToast(error, "error");
      return;
    }
    showToast(`${form.fullName.trim()} was added to the watchlist.`);
    setForm(EMPTY);
    await fetchEntries().then(setEntries, showLoadError);
  }

  async function remove(entry: Entry) {
    const error = await change(`/api/admin/watchlist?id=${entry.id}`, { method: "DELETE" });
    if (error) {
      showToast(error, "error");
      return;
    }
    showToast(`${entry.full_name} was removed from the watchlist.`);
    setEntries((current) => current && current.filter((other) => other.id !== entry.id));
  }

  const input = (name: keyof typeof EMPTY, max: number, type = "text") => (
    <Input
      id={`watch-${name}`}
      type={type}
      value={form[name]}
      maxLength={max}
      required={name === "fullName"}
      onChange={(e) => setForm({ ...form, [name]: e.target.value })}
    />
  );

  return (
    <DashboardShell role="admin" roleLabel="Administrator" personName={profile?.full_name ?? "Admin"}>
      <PageHeader
        title="Watchlist"
        description="People who may not enter this hostel. Guards are warned when one of them arrives."
        action={
          <Link
            href="/dashboard/admin/visitors"
            className="focus-ring rounded-card border border-ink/15 px-4 py-2 text-sm font-medium text-ink hover:bg-ink/5"
          >
            All visitors
          </Link>
        }
      />

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_1.4fr]">
        <form onSubmit={add} className="space-y-4 rounded-card border border-ink/15 bg-paper-dim p-5">
          <p className="text-sm text-ink/70">
            With an ID number or email address, a match cannot be checked in. With only a name, phone
            number or number plate, the guard is asked to compare the person&apos;s ID first.
          </p>
          <FormField label="Full name" htmlFor="watch-fullName" required>
            {input("fullName", 120)}
          </FormField>
          <FormField label="ID number" htmlFor="watch-idNumber">
            {input("idNumber", 60)}
          </FormField>
          <FormField label="Email address" htmlFor="watch-email">
            {input("email", 254, "email")}
          </FormField>
          <FormField label="Phone number" htmlFor="watch-phone">
            {input("phone", 40, "tel")}
          </FormField>
          <FormField label="Number plate" htmlFor="watch-plate">
            {input("plate", 20)}
          </FormField>
          <FormField
            label="Reason"
            htmlFor="watch-reason"
            required
            helpText="Only admins can read this. Write facts only: the person may ask to see it."
          >
            <Textarea
              id="watch-reason"
              rows={3}
              maxLength={500}
              required
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
            />
          </FormField>
          <button
            type="submit"
            disabled={saving}
            className="focus-ring rounded-card bg-azure px-4 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-strong disabled:opacity-60"
          >
            {saving ? "Adding…" : "Add to watchlist"}
          </button>
        </form>

        {entries === null ? (
          <div className="h-32 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
        ) : entries.length === 0 ? (
          <p className="rounded-card border border-ink/10 bg-paper-dim p-6 text-sm text-ink/65">
            Nobody is on the watchlist.
          </p>
        ) : (
          <ul aria-label="Watchlist" className="space-y-3">
            {entries.map((entry) => (
              <li key={entry.id} className="rounded-card border border-ink/10 bg-paper-dim p-4">
                <div className="flex items-start justify-between gap-4">
                  <p className="font-medium text-ink">{entry.full_name}</p>
                  <button
                    onClick={() => setRemoving(entry)}
                    aria-label={`Remove ${entry.full_name}`}
                    className="focus-ring rounded-sm text-sm text-red-700 hover:underline"
                  >
                    Remove
                  </button>
                </div>
                <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  {(
                    [
                      ["ID number", entry.id_number],
                      ["Email", entry.email],
                      ["Phone", entry.phone],
                      ["Number plate", entry.plate],
                    ] as const
                  ).map(
                    ([label, value]) =>
                      value && (
                        <div key={label} className="flex gap-2">
                          <dt className="text-ink/65">{label}</dt>
                          <dd className="break-all text-ink">{value}</dd>
                        </div>
                      )
                  )}
                </dl>
                <p className="mt-2 whitespace-pre-wrap text-sm text-ink/80">{entry.reason}</p>
                <p className="mt-2 text-xs text-ink/65">Added {formatDate(entry.created_at)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && remove(removing)}
        title="Remove from watchlist"
        message={`${removing?.full_name ?? "This person"} will be able to visit again. The saved details are deleted.`}
        confirmLabel="Remove"
        variant="danger"
      />
    </DashboardShell>
  );
}
