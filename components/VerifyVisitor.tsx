"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import WatchlistWarning from "@/components/WatchlistWarning";
import PageHeader from "@/components/ui/PageHeader";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { showToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/context/AuthContext";
import {
  lookupSnapshot,
  SNAPSHOT_STALE_S,
  SNAPSHOT_STORAGE_KEY,
  verifySnapshot,
  type SignedSnapshot,
  type SnapshotEntry,
} from "@/lib/access-code";
import { onQueueChange, recordGateAction, waitingStatuses } from "@/lib/gate-queue";
import { lookupVisit } from "@/lib/guard-lookup";
import type { WatchlistMatch } from "@/lib/watchlist-match";
import Image from "next/image";
import { formatDate, formatDateTime, formatTime } from "@/lib/hostel-time";

interface VisitResult {
  id: string;
  visit_code: string;
  status: string;
  checked_in_at: string | null;
  resident_id?: string;
  is_invitation_fallback?: boolean;
  entry_error?: string | null;
  watchlist?: WatchlistMatch | null;
  invitation_id?: string;
  room_id?: string;
  visitor: { full_name: string; photo_url: string | null; id_verified: boolean; email: string; id: string } | null;
  resident: { full_name: string } | null;
  room: { room_number: string; block: string } | null;
  invitation: { visit_start: string; status: string; visitor_email: string; reason: string | null; vehicle_registration: string | null } | null;
  vehicle?: { registration_number: string; make: string | null; model: string | null; color: string | null } | null;
}

/** Keeps the offline list recent on a page that stays open all shift. */
const SNAPSHOT_REFRESH_MS = 5 * 60 * 1000;

const OFFLINE_ERRORS: Record<string, string> = {
  invalid_snapshot: "The offline list on this device is damaged. Connect to the internet to replace it.",
  invalid_signature: "The offline list on this device is not genuine. Do not rely on it. Connect to the internet to replace it.",
  not_found: "Code not found in the offline list.",
  not_started: "This visit has not started yet.",
  expired: "This code's validity window has passed.",
  too_old: "The offline list is more than a day old, so nobody can be let in with it. Connect to the internet to update it.",
  wrong_clock: "The date or time of this device is wrong. Correct it and try again.",
  offline_no_snapshot: "There is no offline list on this device yet. Connect to the internet once to download it.",
};

/** Posts an action; returns an error message, or null when it was saved. */
async function postAction(url: string, body: Record<string, unknown>): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    const json = await res.json().catch(() => null);
    return json?.error ?? "The action could not be saved. Try again.";
  } catch {
    return "No connection. The action was not saved.";
  }
}

/** Tells the guard how far the offline list can be trusted right now. */
function OfflineListAge({ issuedAt }: { issuedAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  if (issuedAt === null) {
    return <p className="mt-4 text-sm text-amber-200">No offline list on this device yet.</p>;
  }
  const minutes = Math.max(0, Math.round((now / 1000 - issuedAt) / 60));
  const age =
    minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
  return minutes * 60 < SNAPSHOT_STALE_S ? (
    <p className="mt-4 text-sm text-on-navy/60">Offline list updated {age}.</p>
  ) : (
    <p role="alert" className="mt-4 rounded-card border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      Offline list updated {age}. Visits cancelled since then still look valid, so call the resident
      if you are not sure.
    </p>
  );
}

export default function VerifyVisitor({ publicKey }: { publicKey: string }) {
  const { user: profile } = useAuth();
  const [code, setCode] = useState("");
  const [result, setResult] = useState<VisitResult | null>(null);
  const [offline, setOffline] = useState<{ entry: SnapshotEntry; issuedAt: number } | null>(null);
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [actionDone, setActionDone] = useState<string | null>(null);
  const [denyDialogOpen, setDenyDialogOpen] = useState(false);
  const [idVerified, setIdVerified] = useState(false);
  const [differentPerson, setDifferentPerson] = useState(false);
  const snapshotRef = useRef<SignedSnapshot | null>(null);
  const [listIssuedAt, setListIssuedAt] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    function keepList(signed: SignedSnapshot) {
      if (cancelled) return;
      snapshotRef.current = signed;
      setListIssuedAt(signed.issued_at);
    }

    async function loadSaved() {
      try {
        const raw = localStorage.getItem(SNAPSHOT_STORAGE_KEY);
        const saved = raw ? (JSON.parse(raw) as { snapshot?: SignedSnapshot }).snapshot : undefined;
        if (!saved) return;
        // Kept even when it is not genuine: a lookup then says so.
        if (!snapshotRef.current) snapshotRef.current = saved;
        if ((await verifySnapshot(publicKey, saved)).ok && snapshotRef.current === saved) keepList(saved);
      } catch {
        // Unreadable: the same as having no list.
      }
    }

    async function refreshSnapshot() {
      try {
        const res = await fetch("/api/guard/data?type=access_snapshot");
        if (!res.ok) return;
        const signed = (await res.json()).snapshot as SignedSnapshot;
        if (!(await verifySnapshot(publicKey, signed)).ok) return;
        keepList(signed);
        localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify({ snapshot: signed }));
      } catch {
        // Offline: keep the list we already have.
      }
    }

    loadSaved();
    refreshSnapshot();
    // Actions that were just sent are missing from the list we have.
    const stopListening = onQueueChange(() => {
      if (waitingStatuses().size === 0) refreshSnapshot();
    });
    const timer = setInterval(refreshSnapshot, SNAPSHOT_REFRESH_MS);
    window.addEventListener("online", refreshSnapshot);
    return () => {
      cancelled = true;
      clearInterval(timer);
      stopListening();
      window.removeEventListener("online", refreshSnapshot);
    };
  }, [publicKey]);

  useEffect(() => {
    // A page reached by a link is not saved for offline use; save it now, so
    // that reloading during an outage still works.
    if (!("caches" in window) || !navigator.serviceWorker?.controller) return;
    caches
      .keys()
      .then(async ([name]) => name && (await caches.open(name)).add(window.location.pathname))
      .catch(() => {});
  }, []);

  async function verifyOffline(trimmedCode: string) {
    const saved = snapshotRef.current;
    if (!saved) {
      setOfflineError("offline_no_snapshot");
      setLoading(false);
      return;
    }

    const lookup = await lookupSnapshot(publicKey, saved, trimmedCode, waitingStatuses());
    if (!lookup.ok) {
      setOfflineError(lookup.error);
      setLoading(false);
      return;
    }

    setOffline({ entry: lookup.entry, issuedAt: lookup.issued_at });
    setLoading(false);
  }

  async function runSearch(trimmedCode: string) {
    const lookup = await lookupVisit<VisitResult>(trimmedCode);
    if (lookup.kind === "unavailable") {
      await verifyOffline(trimmedCode);
      return;
    }

    if (lookup.kind === "found") {
      // The server may not have heard yet of what was done on this device.
      const status = waitingStatuses().get(lookup.visit.id) ?? lookup.visit.status;
      setResult({ ...lookup.visit, status });
    }
    else if (lookup.kind === "not_found") setNotFound(true);
    else setOfflineError(lookup.message);
    setLoading(false);
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setNotFound(false);
    setResult(null);
    setOffline(null);
    setOfflineError(null);
    setActionDone(null);
    setIdVerified(false);
    setDifferentPerson(false);

    await runSearch(code.trim().toUpperCase());
  }

  async function retryOnline() {
    const target = offline?.entry.code;
    if (!target) return;
    setLoading(true);
    setNotFound(false);
    setOfflineError(null);
    setOffline(null);
    setResult(null);
    setDifferentPerson(false);
    await runSearch(target);
  }

  async function handleAction(action: "approve" | "check_out" | "deny") {
    if (!result || !profile) return;

    const isInvitation = !!result.is_invitation_fallback;
    if (action === "check_out" && isInvitation) return;
    if (action === "approve" && !result.visitor?.id) {
      showToast("This visitor has not registered yet. Ask them to complete registration first.", "error");
      return;
    }

    if (action !== "deny" && !isInvitation) {
      await recordVisit(action === "approve" ? "check_in" : "check_out", result.id, result.visit_code);
      return;
    }

    const requests = {
      approve: { action: "check_in_from_invitation", invitationId: result.id, confirmedDifferent: differentPerson },
      deny: isInvitation
        ? { action: "decline_invitation", invitationId: result.id }
        : { action: "deny_visit", visitId: result.id },
    };

    setLoading(true);
    const error = await postAction("/api/guard/crud", action === "deny" ? requests.deny : requests.approve);
    if (error) {
      // Keep the visit on screen: nothing was saved.
      showToast(error, "error");
      setLoading(false);
      return;
    }

    if (action === "approve") await saveIdCheck();
    finish(action === "approve" ? "checked in" : "denied");
  }

  async function saveIdCheck() {
    if (idVerified && result?.visitor?.id) {
      const idError = await postAction("/api/admin/crud", {
        action: "verify_visitor_id",
        visitorProfileId: result.visitor.id,
        verified: true,
      });
      if (idError) showToast(`Checked in, but the ID check was not saved: ${idError}`, "error");
    }
  }

  /** Checks a visit in or out; without a connection it waits on this device. */
  async function recordVisit(action: "check_in" | "check_out", visitId: string, visitCode: string) {
    if (!profile) return;
    setLoading(true);
    const outcome = await recordGateAction({ action, visitId, code: visitCode, guardId: profile.id, confirmedDifferent: differentPerson || undefined });
    if (outcome.kind === "refused") {
      showToast(outcome.message, "error");
      setLoading(false);
      return;
    }
    const saved = outcome.kind === "saved";
    if (saved && action === "check_in") await saveIdCheck();
    if (!saved && idVerified) showToast("The ID check itself was not saved: no connection.", "error");
    finish(`${action === "check_in" ? "checked in" : "checked out"}${saved ? "" : ", saved on this device"}`);
  }

  function finish(label: string) {
    setLoading(false);
    showToast(`Visitor ${label}.`);
    setActionDone(label);
    setResult(null);
    setOffline(null);
    setCode("");
    setIdVerified(false);
    setDifferentPerson(false);
  }

  /** A listed person stays out; one who only resembles them needs a closer look. */
  const mayEnter = (match: WatchlistMatch | null | undefined) =>
    !match || (match.level === "possible" && differentPerson);
  const canApprove =
    result && result.status === "authorized" && !result.entry_error && mayEnter(result.watchlist);
  const canCheckOut = result && result.status === "checked_in";

  return (
    <DashboardShell role="guard" roleLabel="Guard" personName={profile?.full_name ?? "Guard"}>
      <PageHeader
        title="Verify Visitor"
        description="Enter a visit code to verify a visitor."
        action={
          <Link
            href="/dashboard/guard/deliveries"
            className="focus-ring rounded-card border border-ink/20 px-4 py-2.5 text-sm font-medium text-ink hover:border-ink/40"
          >
            Delivery without a code
          </Link>
        }
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        {/* Search */}
        <div className="rounded-card border border-ink/15 bg-navy p-6 text-on-navy">
          <h2 className="font-display text-xl italic">Enter visit code</h2>
          <p className="mt-2 text-sm text-on-navy/60">Ask the visitor for their visit code (e.g., VF-A2B3C). Without a connection, the list saved on this device is used.</p>
          <form onSubmit={handleSearch} className="mt-5">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="VF-A2B3C"
              className="focus-ring w-full rounded-card border-2 border-on-navy/30 bg-navy-light px-4 py-3 font-mono text-xl tracking-widest text-on-navy placeholder:text-on-navy/30"
            />
            <button
              type="submit"
              disabled={loading || !code.trim()}
              className="focus-ring mt-3 w-full rounded-card bg-azure px-4 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-dark disabled:opacity-60"
            >
              {loading ? "Searching…" : "Verify"}
            </button>
          </form>
          {notFound && (
            <p className="mt-3 text-sm text-red-300">No visit found with that code.</p>
          )}
          {offlineError && (
            <p className="mt-3 text-sm text-red-300">{OFFLINE_ERRORS[offlineError] ?? offlineError}</p>
          )}
          <OfflineListAge issuedAt={listIssuedAt} />
          {actionDone && (
            <p className="mt-3 text-sm text-sage-light">Last action: {actionDone}</p>
          )}
        </div>

        {/* Result */}
        <div>
          {result ? (
            <div className={`rounded-card border p-6 ${
              result.status === "denied" ? "border-red-300 bg-red-50" : "border-sage bg-paper-dim"
            }`}>
              {result.watchlist && ["authorized", "checked_in"].includes(result.status) && (
                <WatchlistWarning
                  match={result.watchlist}
                  inside={result.status === "checked_in"}
                  confirmed={differentPerson}
                  onConfirm={setDifferentPerson}
                />
              )}
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-4">
                  <div className="h-14 w-14 rounded-full bg-ink/10 text-ink/40 flex items-center justify-center text-xl font-medium">
                    {result.visitor?.photo_url ? (
                      <Image src={result.visitor.photo_url} alt="" unoptimized width={56} height={56} className="h-full w-full rounded-full object-cover" />
                    ) : (
                      result.visitor?.full_name?.charAt(0) ?? "?"
                    )}
                  </div>
                  <div>
                    <p className="font-display text-lg text-ink">{result.visitor?.full_name ?? result.invitation?.visitor_email ?? "Unknown Visitor"}</p>
                    <p className="text-sm text-ink/60">Visit Code: {result.visit_code}</p>
                    {result.visitor?.email && (
                      <p className="text-xs text-ink/50">{result.visitor.email}</p>
                    )}
                  </div>
                </div>
                <span className={`rounded-sm border px-2.5 py-1 font-mono text-xs uppercase ${
                  result.status === "checked_in" ? "border-blue-200 bg-blue-50 text-blue-700" :
                  result.status === "authorized" ? "border-azure/20 bg-azure/10 text-azure-dark" :
                  result.status === "denied" ? "border-red-300 bg-red-50 text-red-700" :
                  result.status === "checked_out" ? "border-ink/20 bg-ink/5 text-ink/50" :
                  "border-ink/20 bg-ink/5 text-ink/50"
                }`}>
                  {result.status === "checked_in" ? "Active" : result.status.replace(/_/g, " ")}
                </span>
              </div>

              <div className="mt-5 space-y-3 border-t border-ink/10 pt-4">
                <div className="flex justify-between text-sm">
                  <span className="text-ink/60">Resident</span>
                  <span className="font-medium text-ink">{result.resident?.full_name}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-ink/60">Room</span>
                  <span className="font-medium text-ink">Block {result.room?.block} — Room {result.room?.room_number.replace(/^[AB]-/, "")}</span>
                </div>
                {result.invitation && (
                  <>
                    <div className="flex justify-between text-sm">
                      <span className="text-ink/60">Arrival Date</span>
                      <span className="text-ink">{formatDate(result.invitation.visit_start)}</span>
                    </div>
                    {result.invitation.reason && (
                      <div className="flex justify-between text-sm">
                        <span className="text-ink/60">Reason</span>
                        <span className="text-ink">{result.invitation.reason}</span>
                      </div>
                    )}
                    {result.invitation.vehicle_registration && (
                      <div className="flex justify-between text-sm">
                        <span className="text-ink/60">Vehicle</span>
                        <span className="font-mono text-ink">
                          {result.invitation.vehicle_registration}
                          {result.vehicle && (
                            <span className="text-xs text-ink/50 ml-1">
                              ({result.vehicle.make} {result.vehicle.model} {result.vehicle.color})
                            </span>
                          )}
                        </span>
                      </div>
                    )}
                  </>
                )}
                {result.checked_in_at && (
                  <div className="flex justify-between text-sm">
                    <span className="text-ink/60">Checked in at</span>
                    <span className="text-ink">{formatTime(result.checked_in_at)}</span>
                  </div>
                )}
              </div>

              {/* Warning messages */}
              {result.entry_error && (
                <div className="mt-4 rounded-sm border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {result.entry_error}. Do not allow entry.
                </div>
              )}

              {canApprove && result.visitor?.id && (
                <label className="mt-6 flex items-center gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={idVerified}
                    onChange={(e) => setIdVerified(e.target.checked)}
                    className="h-4 w-4 rounded border-ink/30 text-sage focus:ring-sage"
                  />
                  <span className="text-sm text-ink/70">I have verified this visitor&apos;s ID</span>
                </label>
              )}

              <div className="mt-6 flex gap-3">
                {canApprove && (
                  <button onClick={() => handleAction("approve")} disabled={loading} className="disabled:opacity-60 focus-ring rounded-card bg-sage px-4 py-2.5 text-sm font-medium text-on-navy hover:bg-sage-dim">
                    Check In
                  </button>
                )}
                {canCheckOut && (
                  <button onClick={() => handleAction("check_out")} disabled={loading} className="disabled:opacity-60 focus-ring rounded-card bg-navy px-4 py-2.5 text-sm font-medium text-on-navy hover:bg-navy-light">
                    Check Out
                  </button>
                )}
                {(result.status === "authorized" || result.status === "checked_in") && (
                  <button onClick={() => setDenyDialogOpen(true)} className="focus-ring rounded-card border border-red-300 px-4 py-2.5 text-sm text-red-700 hover:bg-red-50">
                    Deny
                  </button>
                )}
              </div>
            </div>
          ) : offline ? (
            <div className="rounded-card border border-azure/40 bg-paper-dim p-6">
              {offline.entry.watchlist && (
                <WatchlistWarning
                  match={offline.entry.watchlist}
                  inside={offline.entry.status === "checked_in"}
                  confirmed={differentPerson}
                  onConfirm={setDifferentPerson}
                />
              )}
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-display text-lg text-ink">{offline.entry.name}</p>
                  <p className="text-sm text-ink/60">Visit Code: {offline.entry.code}</p>
                </div>
                <span className="rounded-sm border border-azure/20 bg-azure/10 px-2.5 py-1 font-mono text-xs uppercase text-azure-dark">
                  Offline
                </span>
              </div>

              <div className="mt-5 space-y-3 border-t border-ink/10 pt-4">
                <div className="flex justify-between text-sm">
                  <span className="text-ink/60">Type</span>
                  <span className="font-medium text-ink">
                    {offline.entry.kind === "visit" ? "Registered visit" : "Invitation (pre-registered)"}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-ink/60">Status</span>
                  <span className="font-medium text-ink">{offline.entry.status.replace(/_/g, " ")}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-ink/60">Resident</span>
                  <span className="font-medium text-ink">{offline.entry.resident ?? "—"}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-ink/60">Room</span>
                  <span className="font-medium text-ink">
                    {offline.entry.room
                      ? `Block ${offline.entry.block} — Room ${offline.entry.room.replace(/^[AB]-/, "")}`
                      : "—"}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-ink/60">Valid until</span>
                  <span className="text-ink">{formatDateTime(offline.entry.exp * 1000)}</span>
                </div>
              </div>

              <div className="mt-4 rounded-sm border border-azure/30 bg-azure/10 px-4 py-3 text-sm text-azure-dark">
                From the signed offline list of {formatDateTime(offline.issuedAt * 1000)}.{" "}
                {offline.entry.kind === "invitation"
                  ? "This visitor must be checked in with a connection, because no visit exists yet."
                  : "Check the visitor's ID. What you do here is sent once the connection is back."}
              </div>

              {offline.entry.kind === "visit" && offline.entry.status === "authorized" && mayEnter(offline.entry.watchlist) && (
                <button
                  onClick={() => recordVisit("check_in", offline.entry.id, offline.entry.code)}
                  disabled={loading}
                  className="focus-ring mr-3 mt-4 rounded-card bg-sage px-4 py-2.5 text-sm font-medium text-on-navy hover:bg-sage-dim disabled:opacity-60"
                >
                  Check In
                </button>
              )}
              {offline.entry.status === "checked_in" && (
                <button
                  onClick={() => recordVisit("check_out", offline.entry.id, offline.entry.code)}
                  disabled={loading}
                  className="focus-ring mr-3 mt-4 rounded-card bg-navy px-4 py-2.5 text-sm font-medium text-on-navy hover:bg-navy-light disabled:opacity-60"
                >
                  Check Out
                </button>
              )}

              <button
                onClick={retryOnline}
                disabled={loading}
                className="focus-ring mt-4 rounded-card border border-ink/15 px-4 py-2.5 text-sm font-medium text-ink hover:bg-ink/5 disabled:opacity-60"
              >
                {loading ? "Trying…" : "Try online again"}
              </button>
            </div>
          ) : (
            <div className="rounded-card border border-ink/15 bg-paper-dim p-6">
              <p className="text-sm text-ink/50">Enter a visit code to verify a visitor. The system will show the official invitation details including the Resident, Block, Room, and visit validity.</p>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={denyDialogOpen}
        onClose={() => setDenyDialogOpen(false)}
        onConfirm={() => handleAction("deny")}
        title="Deny Visitor"
        message={`Are you sure you want to deny ${result?.visitor?.full_name ?? "this visitor"}? This action will be logged.`}
        confirmLabel="Deny"
        variant="danger"
      />
    </DashboardShell>
  );
}
