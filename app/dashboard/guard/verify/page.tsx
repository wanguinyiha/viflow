"use client";

import { useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import PageHeader from "@/components/ui/PageHeader";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { showToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/context/AuthContext";
import Image from "next/image";

interface VisitResult {
  id: string;
  visit_code: string;
  status: string;
  checked_in_at: string | null;
  resident_id?: string;
  is_invitation_fallback?: boolean;
  invitation_id?: string;
  room_id?: string;
  visitor: { full_name: string; photo_url: string | null; id_verified: boolean; email: string; id: string } | null;
  resident: { full_name: string } | null;
  room: { room_number: string; block: string } | null;
  invitation: { visit_start: string; status: string; visitor_email: string; reason: string | null; vehicle_registration: string | null } | null;
  vehicle?: { registration_number: string; make: string | null; model: string | null; color: string | null } | null;
}

export default function VerifyVisitorPage() {
  const { user: profile } = useAuth();
  const [code, setCode] = useState("");
  const [result, setResult] = useState<VisitResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [actionDone, setActionDone] = useState<string | null>(null);
  const [denyDialogOpen, setDenyDialogOpen] = useState(false);
  const [idVerified, setIdVerified] = useState(false);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setNotFound(false);
    setResult(null);
    setActionDone(null);

    const trimmedCode = code.trim().toUpperCase();

    const res = await fetch(`/api/guard/data?type=search&code=${encodeURIComponent(trimmedCode)}`);
    const json = await res.json();
    const data = (json.data ?? null) as VisitResult | null;

    if (!data) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    setResult(data);
    setLoading(false);
  }

  async function handleAction(action: "approve" | "check_out" | "deny") {
    if (!result || !profile) return;

    const isInvitationFallback = !!result.is_invitation_fallback;

    if (action === "approve") {
      if (isInvitationFallback) {
        if (!result.visitor?.id) {
          showToast("This visitor has not registered yet. Ask them to complete registration first.", "error");
          setLoading(false);
          return;
        }

        const res = await fetch("/api/guard/crud", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "check_in_from_invitation",
            invitationId: result.id,
            visitorId: result.visitor.id,
          }),
        });

        if (!res.ok) {
          const json = await res.json().catch(() => ({ error: "Unknown error" }));
          console.error("Visit create error:", json);
          showToast("Failed to create visit: " + (json.error ?? "Unknown error"), "error");
          setLoading(false);
          return;
        }

        // Mark visitor ID as verified if checkbox was checked
        if (idVerified && result.visitor?.id) {
          await fetch("/api/admin/crud", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "verify_visitor_id",
              data: { visitorProfileId: result.visitor.id, verified: true },
            }),
          });
        }
      } else {
        await fetch("/api/guard/crud", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "check_in_visit", visitId: result.id }),
        });

        // Mark visitor ID as verified if checkbox was checked
        if (idVerified && result.visitor?.id) {
          await fetch("/api/admin/crud", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "verify_visitor_id",
              data: { visitorProfileId: result.visitor.id, verified: true },
            }),
          });
        }
      }
    } else if (action === "check_out") {
      if (!isInvitationFallback) {
        await fetch("/api/guard/crud", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "check_out_visit", visitId: result.id }),
        });
      }
    } else if (action === "deny") {
      if (isInvitationFallback) {
        await fetch("/api/guard/crud", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "decline_invitation", invitationId: result.id }),
        });
      } else {
        await fetch("/api/guard/crud", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "deny_visit", visitId: result.id }),
        });
      }
    }

    const label = action === "approve" ? "checked in" : action === "check_out" ? "checked out" : "denied";
    showToast(`Visitor ${label}.`);
    setActionDone(label);
    setResult(null);
    setCode("");
    setIdVerified(false);
  }

  const canApprove = result && result.status === "authorized";
  const canCheckOut = result && result.status === "checked_in";
  const isCancelled = result?.invitation?.status === "cancelled";

  return (
    <DashboardShell role="guard" roleLabel="Guard" personName={profile?.full_name ?? "Guard"}>
      <PageHeader title="Verify Visitor" description="Enter a visit code to verify a visitor." />

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        {/* Search */}
        <div className="rounded-card border border-ink/15 bg-ink p-6 text-parchment">
          <h2 className="font-display text-xl italic">Enter visit code</h2>
          <p className="mt-2 text-sm text-parchment/60">Ask the visitor for their visit code (e.g., VF-A1B2)</p>
          <form onSubmit={handleSearch} className="mt-5">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="VF-A1B2"
              className="focus-ring w-full rounded-card border-2 border-parchment/30 bg-ink-light px-4 py-3 font-mono text-xl tracking-widest text-parchment placeholder:text-parchment/30"
            />
            <button
              type="submit"
              disabled={loading || !code.trim()}
              className="focus-ring mt-3 w-full rounded-card bg-brass px-4 py-2.5 text-sm font-medium text-ink hover:bg-brass-light disabled:opacity-60"
            >
              {loading ? "Searching…" : "Verify"}
            </button>
          </form>
          {notFound && (
            <p className="mt-3 text-sm text-red-300">No visit found with that code.</p>
          )}
          {actionDone && (
            <p className="mt-3 text-sm text-sage-light">Last action: {actionDone}</p>
          )}
        </div>

        {/* Result */}
        <div>
          {result ? (
            <div className={`rounded-card border p-6 ${
              result.status === "denied" ? "border-red-300 bg-red-50" : "border-sage bg-parchment-dim"
            }`}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-4">
                  <div className="h-14 w-14 rounded-full bg-ink/10 text-ink/40 flex items-center justify-center text-xl font-medium">
                    {result.visitor?.photo_url ? (
                      <Image src={result.visitor.photo_url} alt="" width={56} height={56} className="h-full w-full rounded-full object-cover" />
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
                  result.status === "authorized" ? "border-brass/20 bg-brass/10 text-brass-dark" :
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
                      <span className="text-ink">{new Date(result.invitation.visit_start).toLocaleDateString()}</span>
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
                    <span className="text-ink">{new Date(result.checked_in_at).toLocaleTimeString()}</span>
                  </div>
                )}
              </div>

              {/* Warning messages */}
              {isCancelled && result.status !== "denied" && result.status !== "checked_out" && (
                <div className="mt-4 rounded-sm border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
                  This invitation has been cancelled. Do not allow entry.
                </div>
              )}

              {canApprove && !isCancelled && result.visitor?.id && (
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
                {canApprove && !isCancelled && (
                  <button onClick={() => handleAction("approve")} className="focus-ring rounded-card bg-sage px-4 py-2.5 text-sm font-medium text-parchment hover:bg-sage-dim">
                    Check In
                  </button>
                )}
                {canCheckOut && (
                  <button onClick={() => handleAction("check_out")} className="focus-ring rounded-card bg-ink px-4 py-2.5 text-sm font-medium text-parchment hover:bg-ink-light">
                    Check Out
                  </button>
                )}
                {result.status !== "denied" && result.status !== "checked_out" && (
                  <button onClick={() => setDenyDialogOpen(true)} className="focus-ring rounded-card border border-red-300 px-4 py-2.5 text-sm text-red-700 hover:bg-red-50">
                    Deny
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-card border border-ink/15 bg-parchment-dim p-6">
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
