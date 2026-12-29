"use client";

import { useState } from "react";
import { showToast } from "@/components/ui/Toast";

/** The time by which visitors must have left this hostel. */
export default function CurfewSetting({ initialCurfew }: { initialCurfew: string | null }) {
  const [saved, setSaved] = useState(initialCurfew ?? "");
  const [curfew, setCurfew] = useState(saved);
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ curfew: curfew || null }),
      });
      if (res.ok) {
        setSaved(curfew);
        showToast(curfew ? "Curfew saved" : "Curfew switched off", "success");
      } else {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        showToast(body?.error ?? "The curfew could not be saved.", "error");
      }
    } catch {
      showToast("No connection. The curfew was not saved.", "error");
    }
    setSaving(false);
  }

  return (
    <form onSubmit={save} className="rounded-card border border-ink/15 bg-paper-dim p-5">
      <label htmlFor="curfew" className="text-sm font-medium text-ink">
        Visitors must leave by
      </label>
      <p id="curfew-help" className="mt-1 text-sm text-ink/65">
        Admins, guards and the host are told about visitors who are still inside after this time.
        Leave it empty to go by the end of each visit instead.
      </p>
      <div className="mt-3 flex gap-3">
        <input
          id="curfew"
          type="time"
          value={curfew}
          onChange={(e) => setCurfew(e.target.value)}
          aria-describedby="curfew-help"
          className="focus-ring rounded-card border border-ink/15 bg-paper px-3 py-2 text-sm text-ink"
        />
        <button
          type="submit"
          disabled={saving || curfew === saved}
          className="focus-ring rounded-card bg-azure px-4 py-2 text-sm font-medium text-on-navy hover:bg-azure-strong disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save curfew"}
        </button>
      </div>
    </form>
  );
}
