"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import DashboardShell from "@/components/DashboardShell";
import PageHeader from "@/components/ui/PageHeader";
import type { ResidencyState } from "@/lib/residency";

type Props = {
  personName: string;
  residency: Exclude<ResidencyState, { state: "active" }>;
  hostels: { id: string; name: string }[];
};

const INPUT =
  "focus-ring w-full rounded-card border border-ink/15 bg-paper px-3 py-2.5 text-sm text-ink";
const BUTTON =
  "focus-ring rounded-card bg-azure px-5 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-strong disabled:opacity-60";

export default function JoinHostel({ personName, residency, hostels }: Props) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const refresh = () => startRefresh(() => router.refresh());

  return (
    <DashboardShell role="resident" roleLabel="Resident" personName={personName}>
      <div className="max-w-lg">
        {residency.state === "none" && (
          <RequestForm
            rejection={residency.rejection}
            hostels={hostels}
            onSent={refresh}
            refreshing={refreshing}
          />
        )}

        {residency.state === "pending" && (
          <>
            <PageHeader
              title="Waiting for approval"
              description={`${residency.hostelName} has your request for room ${residency.roomNote}. You can invite visitors once an administrator approves it.`}
            />
            <button type="button" onClick={refresh} disabled={refreshing} className={`${BUTTON} mt-6`}>
              {refreshing ? "Checking…" : "Check again"}
            </button>
          </>
        )}

        {residency.state === "inactive" && (
          <PageHeader
            title="Your residency is not active"
            description="Ask your hostel administrator to activate it. Until then you cannot invite visitors."
          />
        )}
      </div>
    </DashboardShell>
  );
}

function RequestForm({
  rejection,
  hostels,
  onSent,
  refreshing,
}: {
  rejection: { hostelName: string; note: string | null } | null;
  hostels: Props["hostels"];
  onSent: () => void;
  refreshing: boolean;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/resident/residency-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(form)),
      });
      if (res.ok) {
        onSent();
      } else {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "Your request could not be sent. Try again.");
      }
    } catch {
      setError("No connection. Your request was not sent.");
    }
    setSending(false);
  }

  return (
    <>
      <PageHeader
        title="Join your hostel"
        description="Tell us where you live. An administrator checks it before you can invite visitors."
      />

      {rejection && (
        <div className="mt-6 rounded-card border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          {rejection.hostelName} did not approve your last request
          {rejection.note ? `: ${rejection.note}` : "."} You can send a new one.
        </div>
      )}

      {hostels.length === 0 ? (
        <p className="mt-6 text-sm text-ink/65">No hostel is accepting requests right now.</p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="hostelId" className="mb-1 block text-sm font-medium text-ink">Hostel</label>
            <select id="hostelId" name="hostelId" required defaultValue="" className={INPUT}>
              <option value="" disabled>Choose your hostel…</option>
              {hostels.map((hostel) => (
                <option key={hostel.id} value={hostel.id}>{hostel.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="roomNote" className="mb-1 block text-sm font-medium text-ink">Room</label>
            <input id="roomNote" name="roomNote" required maxLength={60} placeholder="Block A, room 4" className={INPUT} />
          </div>
          <div>
            <label htmlFor="studentNumber" className="mb-1 block text-sm font-medium text-ink">
              Student number <span className="font-normal text-ink/65">(optional)</span>
            </label>
            <input id="studentNumber" name="studentNumber" maxLength={40} className={INPUT} />
          </div>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={sending || refreshing} className={BUTTON}>
            {sending || refreshing ? "Sending…" : "Send request"}
          </button>
        </form>
      )}
    </>
  );
}
