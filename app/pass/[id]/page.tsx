"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import VisitorPass from "@/components/ui/VisitorPass";
import Logo from "@/components/ui/Logo";
import { bareRoomNumber } from "@/lib/room-label";

interface InvitationData {
  id: string;
  visit_code: string | null;
  status: string;
  visit_start: string;
  valid_until: string;
  resident: { full_name: string } | null;
  room: { room_number: string; block: string } | null;
  hostel: { name: string; visiting_hours: string } | null;
  visitor: { full_name: string } | null;
}

function StatusShell({
  title,
  message,
  variant = "error",
}: {
  title: string;
  message: string;
  variant?: "error" | "info";
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-6">
      <div className="max-w-md text-center">
        <div
          className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full ${
            variant === "error" ? "bg-red-50 text-red-600" : "bg-azure/10 text-azure-dark"
          }`}
        >
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="12" cy="12" r="10" />
            <path d={variant === "error" ? "M8 12l4 4M16 12l-4 4" : "M12 8v4M12 16h.01"} />
          </svg>
        </div>
        <h1 className="font-display text-3xl italic text-ink">{title}</h1>
        <p className="mt-4 text-ink/65">{message}</p>
        <Link
          href="/"
          className="focus-ring mt-6 inline-block rounded-card bg-azure px-5 py-2.5 text-sm text-on-navy hover:bg-azure-strong"
        >
          Go Home
        </Link>
      </div>
    </div>
  );
}

export default function PassPage() {
  const params = useParams();
  const detailsKept = useSearchParams().get("details") === "kept";
  const [invitation, setInvitation] = useState<InvitationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    async function load() {
      const res = await fetch(
        `/api/public/invitation?id=${encodeURIComponent(String(params.id))}`
      );

      if (res.ok) {
        const json = await res.json();
        setInvitation((json.data as InvitationData | null) ?? null);
      } else {
        setInvitation(null);
      }
      setLoading(false);
    }
    load();
  }, [params.id]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper">
        <p className="font-mono text-sm text-ink/65">Loading pass…</p>
      </div>
    );
  }

  if (!invitation) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper px-6">
        <div className="text-center">
          <h1 className="font-display text-3xl italic text-ink">Pass Not Found</h1>
          <p className="mt-4 text-ink/65">This invitation could not be found.</p>
        </div>
      </div>
    );
  }

  if (invitation.status === "pending") {
    return (
      <StatusShell
        variant="info"
        title="Registration Incomplete"
        message="This visitor has not completed registration yet. Finish the registration form to unlock the pass."
      />
    );
  }

  if (invitation.status === "cancelled") {
    return (
      <StatusShell
        title="Invitation Cancelled"
        message="This invitation has been cancelled by the resident. Ask them to send a new one."
      />
    );
  }

  if (invitation.status === "declined") {
    return (
      <StatusShell
        title="Invitation Declined"
        message="This invitation has been declined."
      />
    );
  }

  if (invitation.status === "expired") {
    return (
      <StatusShell
        title="Invitation Expired"
        message="This invitation is no longer valid. Please ask your host to send a new invitation."
      />
    );
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(invitation!.visit_code ?? "");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-6 py-12">
      <div className="text-center">
        <div className="mb-6">
          <Link href="/" className="inline-flex items-center gap-2">
            <Logo size={24} textClassName="text-xl italic text-ink" />
          </Link>
        </div>

        <VisitorPass
          visitorName={invitation.visitor?.full_name ?? "Visitor"}
          residentName={invitation.resident?.full_name ?? "Resident"}
          hostel={invitation.hostel?.name ?? "Hostel"}
          room={
            invitation.room
              ? `Block ${invitation.room.block}, room ${bareRoomNumber(invitation.room.block, invitation.room.room_number)}`
              : "—"
          }
          visitStart={invitation.visit_start}
          validUntil={invitation.valid_until}
          visitingHours={invitation.hostel?.visiting_hours ?? null}
          visitCode={invitation.visit_code ?? ""}
        />

        <button
          onClick={copyCode}
          className="focus-ring mt-5 rounded-card border border-ink/20 px-4 py-2 text-sm text-ink/70 hover:bg-paper-dim"
        >
          {copied ? "Copied!" : "Copy visit code"}
        </button>

        {detailsKept && (
          <p className="mx-auto mt-6 max-w-sm rounded-sm border border-azure/30 bg-azure/10 px-4 py-3 text-sm text-azure-dark">
            You already have an account, so we kept the details saved on it. To change
            them, log in and choose Respond on your next invitation.
          </p>
        )}

        <p className="mt-8 max-w-sm mx-auto text-sm text-ink/65">
          Bring your ID card: the guard compares it with this pass. Take a screenshot in case you
          have no internet at the gate.
        </p>
      </div>
    </div>
  );
}
