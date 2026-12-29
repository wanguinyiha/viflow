import type { Metadata } from "next";
import OfflineRetry from "@/components/OfflineRetry";

export const metadata: Metadata = {
  title: "Offline — ViFlow",
};

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-paper px-6 text-center">
      <div className="w-14 rounded-[10px] border-2 border-ink p-2">
        <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
          <path
            d="M4 12l5 5L20 6"
            fill="none"
            stroke="var(--color-azure)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <p className="mt-6 font-mono text-xs uppercase tracking-widest text-azure-dark">
        No connection
      </p>
      <h1 className="mt-3 font-display text-3xl font-semibold italic text-ink">
        You&apos;re offline
      </h1>
      <p className="mt-4 max-w-sm text-sm leading-relaxed text-ink-soft">
        ViFlow needs a connection to verify visitors and sync the guest log.
        Cached passes can still be checked while you&apos;re offline.
      </p>
      <OfflineRetry />
    </main>
  );
}
