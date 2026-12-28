"use client";

import { useState } from "react";
import { showToast } from "@/components/ui/Toast";

export default function ChangePasswordButton() {
  const [sending, setSending] = useState(false);

  async function requestLink() {
    setSending(true);
    try {
      const res = await fetch("/api/me/password-reset", { method: "POST" });
      if (res.ok) {
        showToast("Reset link sent. Check your email.");
      } else {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        showToast(body?.error ?? "The reset email could not be sent.", "error");
      }
    } catch {
      showToast("No connection. The reset email was not sent.", "error");
    }
    setSending(false);
  }

  return (
    <button
      type="button"
      onClick={requestLink}
      disabled={sending}
      className="focus-ring mt-4 rounded-card border border-ink/20 px-4 py-2 text-sm text-ink hover:border-ink/40 disabled:opacity-60"
    >
      {sending ? "Sending…" : "Change Password"}
    </button>
  );
}
