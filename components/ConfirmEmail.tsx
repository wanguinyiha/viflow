"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { signOut } from "@/lib/auth";

const URL = "/api/me/email-confirmation";

/** Shown instead of the dashboard until the email address is confirmed. */
export default function ConfirmEmail({ email }: { email: string }) {
  const router = useRouter();
  const [opening, startOpening] = useTransition();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  async function send(init: RequestInit): Promise<boolean> {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(URL, init);
      if (res.ok) return true;
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setMessage({ text: body?.error ?? "Something went wrong. Please try again.", isError: true });
    } catch {
      setMessage({ text: "No connection. Please try again.", isError: true });
    } finally {
      setBusy(false);
    }
    return false;
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    const confirmed = await send({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (confirmed) startOpening(() => router.refresh());
  }

  async function sendAgain() {
    if (await send({ method: "PUT" })) {
      setCode("");
      setMessage({ text: "A new code is on its way. Older codes no longer work.", isError: false });
    }
  }

  return (
    <AuthShell
      eyebrow="One last step"
      title="Confirm your email"
      subtitle={`We sent a 6-digit code to ${email}. It works for 30 minutes.`}
      footer={
        <>
          Wrong address?{" "}
          <button type="button" onClick={signOut} className="focus-ring font-medium text-ink underline underline-offset-2">
            Log out
          </button>{" "}
          and sign up again.
        </>
      }
    >
      <form onSubmit={confirm} className="space-y-4">
        <div>
          <label htmlFor="code" className="mb-1 block text-sm font-medium text-ink">
            Code
          </label>
          <input
            id="code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            required
            className="focus-ring w-full rounded-card border border-ink/15 bg-paper px-3 py-2.5 font-mono text-lg tracking-[0.3em] text-ink"
          />
        </div>
        {message && (
          <p role="status" className={`text-sm ${message.isError ? "text-red-700" : "text-ink/70"}`}>
            {message.text}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || opening || code.length !== 6}
          className="focus-ring w-full rounded-card bg-azure px-5 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-strong disabled:opacity-60"
        >
          {opening ? "Opening…" : "Confirm"}
        </button>
        <button
          type="button"
          onClick={sendAgain}
          disabled={busy || opening}
          className="focus-ring text-sm font-medium text-ink underline underline-offset-2 disabled:opacity-60"
        >
          Send a new code
        </button>
      </form>
    </AuthShell>
  );
}
