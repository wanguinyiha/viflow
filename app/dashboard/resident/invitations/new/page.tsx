"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import DashboardShell from "@/components/DashboardShell";
import PageHeader from "@/components/ui/PageHeader";
import FormField, { Input, Textarea } from "@/components/ui/FormField";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import { useLoadError } from "@/lib/use-load-error";
import type { FavouriteVisitor } from "@/lib/types";

function CreateInvitationContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefillVisitorId = searchParams.get("visitor");
  const { user: profile } = useAuth();
  const showLoadError = useLoadError();
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [emailSent, setEmailSent] = useState(false);
  const [activeVisits, setActiveVisits] = useState(0);
  const [email, setEmail] = useState("");
  const [visitorName, setVisitorName] = useState("");
  const [arrivalDate, setArrivalDate] = useState("");
  const [reason, setReason] = useState("");
  const [vehiclePlate, setVehiclePlate] = useState("");
  const [residentRoomId, setResidentRoomId] = useState<string | null>(null);
  const [favourites, setFavourites] = useState<FavouriteVisitor[]>([]);
  const [selectedFavId, setSelectedFavId] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      if (!profile) return;

      // Room, active-visit count and favourites are independent — fetch together.
      const [room, active, { data: favs }] = await Promise.all([
        fetchJson<{ room_id: string | null }>("/api/resident/data?type=room"),
        fetchJson<{ data: unknown[] }>("/api/resident/data?type=active"),
        fetchJson<{ data: FavouriteVisitor[] }>("/api/resident/data?type=favourites"),
      ]);
      setResidentRoomId(room.room_id);
      setActiveVisits(active.data.length);
      setFavourites(favs);

      // If prefilling from favourite, load visitor info
      if (prefillVisitorId) {
        // Check if this visitor is a favourite and select it
        const matchedFav = favs.find((f) => f.visitor_id === prefillVisitorId);
        if (matchedFav) {
          setEmail(matchedFav.visitor?.email || matchedFav.visitor_email || "");
          setVisitorName(matchedFav.visitor?.full_name || matchedFav.visitor_name || "");
          setSelectedFavId(matchedFav.id);
        }
      }

      setLoading(false);
    }
    load().catch(showLoadError);
  }, [profile, prefillVisitorId, showLoadError]);

  function selectFavourite(fav: FavouriteVisitor) {
    setSelectedFavId(fav.id);
    setEmail(fav.visitor_email || fav.visitor?.email || "");
    setVisitorName(fav.visitor_name || fav.visitor?.full_name || "");
    setVehiclePlate("");
  }

  function clearSelection() {
    setSelectedFavId(null);
    setEmail("");
    setVisitorName("");
    setVehiclePlate("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError("");

    if (!profile) return;

    if (!residentRoomId) {
      setError("You need a room assigned to create invitations. Contact an administrator.");
      setSending(false);
      return;
    }

    // Check if visitor already exists
    let visitorId = prefillVisitorId ?? undefined;
    if (!visitorId && email) {
      const searchRes = await fetch(
        `/api/resident/data?type=search_visitors&q=${encodeURIComponent(email)}`
      );
      const searchJson = await searchRes.json();
      const match = (searchJson.data ?? []).find(
        (v: { id: string; email: string }) => v.email === email
      );
      visitorId = match?.id;
    }

    const res = await fetch("/api/resident/crud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_invitation",
        visitorEmail: email,
        visitorName: visitorName || undefined,
        visitorId: visitorId || undefined,
        roomId: residentRoomId,
        visitStart: arrivalDate,
        reason: reason || undefined,
        vehicleRegistration: vehiclePlate || undefined,
      }),
    });
    const json = await res.json();
    const invitation = res.ok ? json.invitation : null;

    if (!res.ok) {
      setError(json.error ?? "Failed to create invitation.");
      setSending(false);
      return;
    }

    // Send email (awaited so the request completes before navigation)
    if (invitation) {
      try {
        const emailRes = await fetch("/api/email/invitation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ invitationId: invitation.id }),
        });
        const emailData = await emailRes.json();
        if (emailData.emailSent) {
          setEmailSent(true);
        } else {
          console.error("Email send failed:", emailData.error);
        }
      } catch (e) {
        console.error("Email send failed:", e);
      }
    }

    router.push("/dashboard/resident/invitations");
  }

  if (loading || !profile) {
    return (
      <DashboardShell role="resident" roleLabel="Resident" personName="Loading…">
        <div className="h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="resident" roleLabel="Resident" personName={profile.full_name}>
      <PageHeader title="Create Invitation" description="Send an invitation to a visitor." />

      <div className="mt-8 max-w-lg">
        {!residentRoomId && (
          <div className="mb-6 rounded-sm border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
            You do not have a room assigned. Contact an administrator to assign a room before creating invitations.
          </div>
        )}

        {emailSent && (
          <div className="mb-6 rounded-sm border border-sage bg-sage/5 px-4 py-3 text-sm text-sage-dim">
            Invitation created! An email has been sent to the visitor.
          </div>
        )}

        {/* Favourite visitors quick-select */}
        {favourites.length > 0 && (
          <div className="mb-6">
            <p className="mb-2 text-sm font-medium text-ink/65">Quick select from favourites</p>
            <div className="flex flex-wrap gap-2">
              {favourites.map((fav) => {
                const isSelected = selectedFavId === fav.id;
                const displayName = fav.visitor_name || fav.visitor?.full_name || "Unknown";
                return (
                  <button
                    key={fav.id}
                    onClick={() => (isSelected ? clearSelection() : selectFavourite(fav))}
                    className={`focus-ring inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors disabled:opacity-60 ${
                      isSelected
                        ? "border-ink bg-navy text-on-navy"
                        : "border-ink/20 bg-paper-dim text-ink hover:border-ink/40"
                    }`}
                  >
                    <span className="h-5 w-5 rounded-full bg-ink/10 text-[10px] font-medium text-ink flex items-center justify-center">
                      {displayName.charAt(0)}
                    </span>
                    {displayName}
                    {isSelected && (
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M3 7l3 3 5-5" />
                      </svg>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="rounded-sm border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
          )}

          <div className="rounded-card border border-ink/15 bg-paper-dim p-4">
            <p className="text-sm text-ink/65">
              Active visitors: <span className="font-medium text-ink">{activeVisits}/4</span>
            </p>
          </div>

          <FormField label="Visitor Email" htmlFor="email" required>
            <Input id="email" type="email" required value={email} onChange={(e) => { setEmail(e.target.value); setSelectedFavId(null); }} placeholder="visitor@example.com" />
          </FormField>
          <FormField label="Visitor Name (optional)" htmlFor="name" helpText="If the visitor is already registered, this is for reference only.">
            <Input id="name" type="text" value={visitorName} onChange={(e) => { setVisitorName(e.target.value); setSelectedFavId(null); }} placeholder="Amara Kimani" />
          </FormField>
          <FormField label="Arrival Date" htmlFor="arrival" required helpText="The guard will log the check-in time when the visitor arrives.">
            <Input id="arrival" type="date" required value={arrivalDate} onChange={(e) => setArrivalDate(e.target.value)} />
          </FormField>
          <FormField label="Reason (optional)" htmlFor="reason">
            <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Personal visit, study session, etc." rows={3} />
          </FormField>
          <FormField label="Vehicle Registration (optional)" htmlFor="plate">
            <Input id="plate" type="text" value={vehiclePlate} onChange={(e) => setVehiclePlate(e.target.value)} placeholder="KDA 214B" />
          </FormField>

          <div className="flex gap-3 pt-2">
            <button type="submit" disabled={sending || !residentRoomId} className="focus-ring rounded-card bg-azure px-5 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-strong disabled:opacity-60">
              {sending ? "Sending…" : "Send Invitation"}
            </button>
            <a href="/dashboard/resident" className="focus-ring rounded-card border border-ink/20 px-5 py-2.5 text-sm text-ink hover:border-ink/40">
              Cancel
            </a>
          </div>
        </form>
      </div>
    </DashboardShell>
  );
}

export default function CreateInvitationPage() {
  return (
    <Suspense fallback={
      <DashboardShell role="resident" roleLabel="Resident" personName="Loading…">
        <div className="h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      </DashboardShell>
    }>
      <CreateInvitationContent />
    </Suspense>
  );
}
