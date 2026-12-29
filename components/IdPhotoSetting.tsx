"use client";

import { useState } from "react";
import { showToast } from "@/components/ui/Toast";
import { MAX_ID_PHOTO_DAYS } from "@/lib/policy";

/** How long this hostel keeps ID photos after a visitor's last visit. */
export default function IdPhotoSetting({ initialDays }: { initialDays: number }) {
  const [savedDays, setSavedDays] = useState(initialDays);
  const [days, setDays] = useState(String(initialDays));
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idPhotoDays: Number(days) }),
      });
      if (res.ok) {
        setSavedDays(Number(days));
        showToast("Setting saved", "success");
      } else {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        showToast(body?.error ?? "The setting could not be saved.", "error");
      }
    } catch {
      showToast("No connection. The setting was not saved.", "error");
    }
    setSaving(false);
  }

  return (
    <form onSubmit={save} className="rounded-card border border-ink/15 bg-paper-dim p-5">
      <label htmlFor="id-photo-days" className="text-sm font-medium text-ink">
        Days to keep photos of visitors and their IDs
      </label>
      <p id="id-photo-help" className="mt-1 text-sm text-ink/65">
        Counted from the end of a visitor&apos;s last visit. After that the photo is deleted for
        good. The visitor&apos;s name, ID number and visit history stay.
      </p>
      <div className="mt-3 flex gap-3">
        <input
          id="id-photo-days"
          type="number"
          min={1}
          max={MAX_ID_PHOTO_DAYS}
          required
          value={days}
          onChange={(e) => setDays(e.target.value)}
          aria-describedby="id-photo-help"
          className="focus-ring w-28 rounded-card border border-ink/15 bg-paper px-3 py-2 text-sm text-ink"
        />
        <button
          type="submit"
          disabled={saving || Number(days) === savedDays}
          className="focus-ring rounded-card bg-azure px-4 py-2 text-sm font-medium text-on-navy hover:bg-azure-strong disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
