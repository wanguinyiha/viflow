"use client";

export default function OfflineRetry() {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="mt-8 rounded-lg bg-azure px-6 py-3 text-sm font-semibold text-on-navy transition hover:bg-azure-strong"
    >
      Try again
    </button>
  );
}
