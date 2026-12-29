"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import DashboardShell from "@/components/DashboardShell";
import PageHeader from "@/components/ui/PageHeader";
import ShareInvitation from "@/components/ShareInvitation";
import { StatusBadge } from "@/components/ui/StatusBadge";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { showToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/context/AuthContext";
import type { Invitation } from "@/lib/types";
import { formatDate, formatDateTime } from "@/lib/hostel-time";
import { roomLabel } from "@/lib/room-label";

export default function InvitationDetailPage() {
  const params = useParams();
 const { user: profile, loading: authLoading } = useAuth();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCancel, setShowCancel] = useState(false);

  useEffect(() => {
    async function load() {
      if (!profile) return;

      const res = await fetch(
        `/api/resident/data?type=invitation&id=${encodeURIComponent(String(params.id))}`
      );
      const data = res.ok ? (await res.json()).data : null;

      setInvitation(data as Invitation | null);
      setLoading(false);
    }
    load();
  }, [params.id, profile]);

  async function handleCancel() {
    if (!invitation) return;
    const res = await fetch("/api/resident/crud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel_invitation", invitationId: invitation.id }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      showToast(json?.error ?? "Failed to cancel invitation.", "error");
      return;
    }
    setInvitation({ ...invitation, status: "cancelled" });
    showToast("Invitation cancelled.");
  }

  if (authLoading || loading || !profile || !invitation) {
    return (
      <DashboardShell role="resident" roleLabel="Resident" personName="Loading…">
        <div className="h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="resident" roleLabel="Resident" personName={profile.full_name}>
          <PageHeader
        title="Invitation Details"
        action={
          invitation.status === "pending" && (
            <button onClick={() => setShowCancel(true)} className="focus-ring rounded-card border border-red-300 px-4 py-2 text-sm text-danger hover:bg-danger/10">
              Cancel Invitation
            </button>
          )
        }
      />

      <div className="mt-8 max-w-lg">
        <div className="rounded-card border border-ink/15 bg-paper-dim p-6 space-y-4">
          <div className="flex justify-between border-b border-ink/10 pb-3">
            <span className="text-sm text-ink/65">Visitor</span>
            <span className="text-sm font-medium text-ink">{invitation.visitor?.full_name || invitation.visitor_email}</span>
          </div>
          <div className="flex justify-between border-b border-ink/10 pb-3">
            <span className="text-sm text-ink/65">Email</span>
            <span className="text-sm text-ink">{invitation.visitor_email}</span>
          </div>
          <div className="flex justify-between border-b border-ink/10 pb-3">
            <span className="text-sm text-ink/65">Room</span>
            <span className="text-sm font-medium text-ink">{invitation.room && roomLabel(invitation.room)}</span>
          </div>
          <div className="flex justify-between border-b border-ink/10 pb-3">
            <span className="text-sm text-ink/65">Status</span>
            <StatusBadge status={invitation.status} type="invitation" />
          </div>
          <div className="flex justify-between border-b border-ink/10 pb-3">
            <span className="text-sm text-ink/65">Arrival Date</span>
            <span className="text-sm text-ink">{formatDate(invitation.visit_start)}</span>
          </div>
          {invitation.reason && (
            <div className="flex justify-between border-b border-ink/10 pb-3">
              <span className="text-sm text-ink/65">Reason</span>
              <span className="text-sm text-ink">{invitation.reason}</span>
            </div>
          )}
          {invitation.vehicle_registration && (
            <div className="flex justify-between border-b border-ink/10 pb-3">
              <span className="text-sm text-ink/65">Vehicle</span>
              <span className="text-sm text-ink">{invitation.vehicle_registration}</span>
            </div>
          )}
          <div className="flex justify-between pb-1">
            <span className="text-sm text-ink/65">Created</span>
            <span className="text-sm text-ink">{formatDateTime(invitation.created_at)}</span>
          </div>
        </div>

        {["pending", "accepted"].includes(invitation.status) && (
          <div className="mt-6">
            <ShareInvitation
              invitation={{ ...invitation, visitor_name: invitation.visitor?.full_name ?? invitation.visitor_name }}
            />
          </div>
        )}

        <p className="mt-6 text-sm text-ink/65">
          The guard will check out the visitor when they leave. A new invitation is required for future visits.
        </p>
      </div>

      <ConfirmDialog
        open={showCancel}
        onClose={() => setShowCancel(false)}
        onConfirm={handleCancel}
        title="Cancel Invitation"
        message="Are you sure you want to cancel this invitation? The visitor will no longer be able to use it."
        confirmLabel="Cancel Invitation"
        variant="danger"
      />
    </DashboardShell>
  );
}
