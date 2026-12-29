"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import DashboardShell from "@/components/DashboardShell";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import { useLoadError } from "@/lib/use-load-error";
import type { VisitorProfile } from "@/lib/types";
import { formatDate, formatDateTime } from "@/lib/hostel-time";
import { visitWindow } from "@/lib/visit-window";
import { roomLabel } from "@/lib/room-label";

interface ConsentState {
  policy_version: string;
  status: "granted" | "withdrawn" | "none";
  granted_at: string | null;
  withdrawn_at: string | null;
}

interface Invitation {
  id: string;
  visit_start: string;
  visit_end: string | null;
  reason: string | null;
  status: string;
  resident_id: string;
  resident: { full_name: string } | null;
  room: { room_number: string; block: string } | null;
}

interface Visit {
  id: string;
  invitation_id: string;
  visit_code: string;
  status: string;
  checked_in_at: string | null;
  checked_out_at: string | null;
  created_at: string;
  resident_id: string;
  room_id: string;
  resident: { full_name: string } | null;
  room: { room_number: string; block: string } | null;
}

export default function VisitorDashboard() {
  const { user: profile, loading: authLoading } = useAuth();
  const showLoadError = useLoadError();
  const [visitorProfile, setVisitorProfile] = useState<(VisitorProfile & { vehicles?: string[] }) | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [consent, setConsent] = useState<ConsentState | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading || !profile) return;

    async function load() {
      if (!profile) return;

      const [visitor, invited, visited, consentState] = await Promise.all([
        fetchJson<{ data: (VisitorProfile & { vehicles?: string[] }) | null }>("/api/visitor/data?type=profile"),
        fetchJson<{ data: Invitation[] }>("/api/visitor/data?type=invitations"),
        fetchJson<{ data: Visit[] }>("/api/visitor/data?type=visits"),
        fetchJson<ConsentState>("/api/me/consent"),
      ]);
      setVisitorProfile(visitor.data);
      setInvitations(invited.data);
      setVisits(visited.data);
      setConsent(consentState);

      setLoading(false);
    }
    load().catch(showLoadError);
  }, [authLoading, profile, showLoadError]);

  async function withdrawConsent() {
    setWithdrawing(true);
    const res = await fetch("/api/me/consent", { method: "POST" });
    if (res.ok) setConsent(await res.json());
    setWithdrawing(false);
  }

  if (authLoading || loading || !profile) {
    return (
      <DashboardShell role="visitor" roleLabel="Visitor" personName="Loading…">
        <p className="font-mono text-[13px] text-azure-dark">Loading…</p>
      </DashboardShell>
    );
  }

  const next = invitations
    .filter(
      (inv) =>
        ["pending", "accepted"].includes(inv.status) &&
        visitWindow(new Date(inv.visit_start), inv.visit_end ? new Date(inv.visit_end) : null).closesAt >
          new Date() &&
        !visits.some((v) => v.invitation_id === inv.id && v.checked_out_at)
    )
    .sort((a, b) => a.visit_start.localeCompare(b.visit_start))[0];
  const inside = visits.some((v) => v.invitation_id === next?.id && v.status === "checked_in");

  return (
    <DashboardShell role="visitor" roleLabel="Visitor" personName={profile.full_name}>
      <h1 className="font-display text-3xl italic text-ink">Welcome back, {profile.full_name.split(" ")[0]}.</h1>

      <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <div className="rounded-card border border-ink/15 bg-navy p-6 text-on-navy">
          <h2 className="font-display text-xl">{inside ? "Your visit now" : "Your next visit"}</h2>
          {next ? (
            <>
              <p className="mt-3 text-lg">{next.resident?.full_name ?? "Resident"}</p>
              <p className="text-sm text-on-navy/75">{formatDateTime(next.visit_start)}</p>
              <Link
                href={next.status === "accepted" ? `/pass/${next.id}` : `/register?invitation=${next.id}`}
                className="focus-ring mt-5 inline-block rounded-card bg-azure px-5 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-strong"
              >
                {next.status === "accepted" ? "Show my pass" : "Accept invitation"}
              </Link>
            </>
          ) : (
            <p className="mt-3 text-sm text-on-navy/75">
              Nothing planned. A resident has to invite you first.
            </p>
          )}
        </div>

        <div className="rounded-card border border-ink/15 bg-paper-dim p-6">
          <h2 className="font-display text-xl text-ink">Your profile</h2>
          <dl className="mt-4 space-y-3 text-[15px]">
            <div className="flex justify-between border-b border-ink/10 pb-2">
              <dt className="text-ink/65">ID document</dt>
              <dd
                className={
                  visitorProfile?.id_verified
                    ? "text-sage-dim"
                    : visitorProfile?.id_document_url
                      ? "text-azure-dark"
                      : "text-ink/65"
                }
              >
                {visitorProfile?.id_verified
                  ? "Verified"
                  : visitorProfile?.id_document_url
                    ? "Awaiting review"
                    : "Not uploaded"}
              </dd>
            </div>
            <div className="flex justify-between border-b border-ink/10 pb-2">
              <dt className="text-ink/65">Photo</dt>
              <dd className={visitorProfile?.photo_verified ? "text-sage-dim" : "text-ink/65"}>
                {visitorProfile?.photo_verified ? "Verified" : visitorProfile?.photo_url ? "Awaiting review" : "Not uploaded"}
              </dd>
            </div>
            <div className="flex justify-between pb-1">
              <dt className="text-ink/65">Vehicle</dt>
              <dd className="font-mono text-ink/70">{visitorProfile?.vehicles?.join(", ") || "None"}</dd>
            </div>
          </dl>
          <Link href="/register" className="focus-ring mt-5 inline-block rounded-card border border-ink/20 px-4 py-2 text-sm text-ink hover:border-ink/40">
            Edit profile
          </Link>
        </div>
      </div>

      <div className="mt-10 rounded-card border border-ink/15 bg-paper-dim p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl text-ink">Privacy &amp; consent</h2>
            <p className="mt-1 max-w-xl text-sm text-ink/65">
              {consent?.status === "granted" ? (
                <>
                  Consent to the Privacy Policy (v{consent.policy_version}) recorded
                  {consent.granted_at
                    ? ` on ${formatDate(consent.granted_at)}`
                    : ""}
                  .
                </>
              ) : consent?.status === "withdrawn" ? (
                <>Consent withdrawn on {consent.withdrawn_at ? formatDate(consent.withdrawn_at) : "an earlier date"}.</>
              ) : (
                <>No consent on record for the current privacy policy.</>
              )}
            </p>
          </div>
          {consent?.status === "granted" && (
            <button
              type="button"
              onClick={withdrawConsent}
              disabled={withdrawing}
              className="focus-ring rounded-card border border-ink/20 px-4 py-2 text-sm text-ink hover:border-ink/40 disabled:opacity-60"
            >
              {withdrawing ? "Withdrawing…" : "Withdraw consent"}
            </button>
          )}
        </div>
      </div>

      <div className="mt-10">
        <h2 className="font-display text-xl text-ink">Invitations</h2>
        {invitations.length === 0 ? (
          <p className="mt-4 text-sm text-ink/65">No invitations yet.</p>
        ) : (
          <div className="mt-4 divide-y divide-ink/10 rounded-card border border-ink/15 bg-paper-dim">
            {invitations.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <div>
                  <p className="text-[15px] text-ink">{inv.resident?.full_name ?? "Resident"}</p>
                  <p className="text-sm text-ink/65">
                    {inv.visit_start ? formatDateTime(inv.visit_start) : "TBD"}
                    {inv.reason ? ` · ${inv.reason}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusBadge status={inv.status} type="invitation" />
                  {inv.status === "pending" && (
                    <Link
                      href={`/register?invitation=${inv.id}`}
                      className="focus-ring rounded-card bg-azure px-4 py-2 text-sm text-on-navy hover:bg-azure-strong"
                    >
                      Respond
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-10">
        <h2 className="font-display text-xl text-ink">Visit history</h2>
        {visits.length === 0 ? (
          <p className="mt-4 text-sm text-ink/65">No visits yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-card border border-ink/15">
            <table className="w-full min-w-[420px] border-collapse text-left">
              <thead>
                <tr className="border-b border-ink/15 bg-paper-dim text-sm text-ink/65">
                  <th className="px-6 py-3 font-medium">Date</th>
                  <th className="px-6 py-3 font-medium">Host</th>
                  <th className="px-6 py-3 font-medium">Room</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {visits.map((v) => (
                  <tr key={v.id} className="border-b border-ink/10 last:border-b-0">
                    <td className="px-6 py-3 font-mono text-sm text-ink/70">
                      {formatDate(v.created_at)}
                    </td>
                    <td className="px-6 py-3 text-[15px] text-ink">{v.resident?.full_name ?? "—"}</td>
                    <td className="px-6 py-3 text-[15px] text-ink/70">
                      {v.room ? roomLabel(v.room) : "—"}
                    </td>
                    <td className="px-6 py-3"><StatusBadge status={v.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
