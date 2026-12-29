"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AuthShell from "@/components/AuthShell";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  // Derived, not effect-driven: the Suspense boundary already guarantees
  // searchParams is resolved before this form renders.
  const validToken = Boolean(token && token.length >= 20);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({} as { error?: string }));
        setError(data.error ?? "Could not update the password. Please request a new link.");
        setLoading(false);
        return;
      }

      setSuccess(true);
      setTimeout(() => router.push("/login"), 3000);
    } catch {
      setError("Something went wrong. Please try again.");
      setLoading(false);
    }
  }

  if (!validToken) {
    return (
      <AuthShell
        eyebrow="Set new password"
        title="Create a new password."
        subtitle="Your password should be at least 8 characters long."
        footer={
          <a href="/login" className="focus-ring rounded-sm font-medium text-ink underline underline-offset-2">
            Back to login
          </a>
        }
      >
        <div className="rounded-card border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">
          <p className="font-medium">Invalid reset link</p>
          <p className="mt-1">
            This password reset link is invalid or has expired.
            Please request a new one.
          </p>
          <a href="/forgot-password" className="mt-3 inline-block font-medium text-ink underline underline-offset-2">
            Request new link
          </a>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      eyebrow="Set new password"
      title="Create a new password."
      subtitle="Your password should be at least 8 characters long."
      footer={
        <>
          <a href="/login" className="focus-ring rounded-sm font-medium text-ink underline underline-offset-2">
            Back to login
          </a>
        </>
      }
    >
      {success ? (
        <div className="rounded-card border border-sage bg-sage/5 px-5 py-4 text-sm text-sage-dim">
          <p className="font-medium">Password updated</p>
          <p className="mt-1">
            Your password has been updated. Redirecting to login...
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="rounded-sm border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}
          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-ink/80">
              New password
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="focus-ring w-full rounded-sm border border-ink/20 bg-paper px-3.5 py-2.5 text-[15px] text-ink outline-none transition-colors placeholder:text-ink/65 hover:border-ink/35 focus:border-azure"
              placeholder="••••••••"
            />
          </div>
          <div>
            <label htmlFor="confirm" className="mb-1.5 block text-sm font-medium text-ink/80">
              Confirm new password
            </label>
            <input
              id="confirm"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="focus-ring w-full rounded-sm border border-ink/20 bg-paper px-3.5 py-2.5 text-[15px] text-ink outline-none transition-colors placeholder:text-ink/65 hover:border-ink/35 focus:border-azure"
              placeholder="••••••••"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="focus-ring w-full rounded-card bg-azure px-6 py-3.5 font-body text-[15px] font-medium text-on-navy transition-colors hover:bg-azure-strong disabled:opacity-60"
          >
            {loading ? "Updating..." : "Update password"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export default function ResetPassword() {
  return (
    <Suspense
      fallback={
        <AuthShell
          eyebrow="Set new password"
          title="Verifying your link..."
          subtitle="Please wait while we verify your password reset link."
          footer={<span />}
        >
          <div className="py-8 text-center">
            <p className="font-mono text-sm text-ink/65">Verifying...</p>
          </div>
        </AuthShell>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
