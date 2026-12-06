"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import VisitorPass from "@/components/ui/VisitorPass";

interface InvitationData {
  id: string;
  visit_code: string;
  status: string;
  visit_start: string;
  resident: { full_name: string } | null;
  room: { room_number: string; block: string } | null;
  hostel: { name: string } | null;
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
    <div className="flex min-h-screen items-center justify-center bg-parchment px-6">
      <div className="max-w-md text-center">
        <div
          className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full ${
            variant === "error" ? "bg-red-50 text-red-600" : "bg-brass/10 text-brass-dark"
          }`}
        >
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="12" cy="12" r="10" />
            <path d={variant === "error" ? "M8 12l4 4M16 12l-4 4" : "M12 8v4M12 16h.01"} />
          </svg>
        </div>
        <h1 className="font-display text-3xl italic text-ink">{title}</h1>
        <p className="mt-4 text-ink/60">{message}</p>
        <Link
          href="/"
          className="focus-ring mt-6 inline-block rounded-card bg-ink px-5 py-2.5 text-sm text-parchment hover:bg-ink-light"
        >
          Go Home
        </Link>
      </div>
    </div>
  );
}

export default function PassPage() {
  const params = useParams();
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
      <div className="flex min-h-screen items-center justify-center bg-parchment">
        <p className="font-mono text-sm text-ink/50">Loading pass…</p>
      </div>
    );
  }

  if (!invitation) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-parchment px-6">
        <div className="text-center">
          <h1 className="font-display text-3xl italic text-ink">Pass Not Found</h1>
          <p className="mt-4 text-ink/60">This invitation could not be found.</p>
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

  const start = new Date(invitation.visit_start);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(invitation!.visit_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-parchment px-6 py-12">
      <div className="text-center">
        <div className="mb-6">
          <Link href="/" className="inline-flex items-center gap-2">
            <svg width="24" height="24" viewBox="0 0 26 26" fill="none" aria-hidden="true">
              <rect x="1" y="1" width="24" height="24" rx="3" stroke="#16233B" strokeWidth="1.5" />
              <path d="M6 9.5L13 17L20 6" stroke="#B8863B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="font-display text-xl italic text-ink">ViFlow</span>
          </Link>
        </div>

        <VisitorPass
          visitorName={invitation.visitor?.full_name ?? "Visitor"}
          residentName={invitation.resident?.full_name ?? "Resident"}
          hostel={invitation.hostel?.name ?? "Hostel"}
          room={`${invitation.room?.room_number ?? "?"}, ${invitation.room?.block ?? "?"}`}
          visitDate={start.toLocaleDateString()}
          validFrom={start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          visitCode={invitation.visit_code}
        />

        <button
          onClick={copyCode}
          className="focus-ring mt-5 rounded-card border border-ink/20 px-4 py-2 text-sm text-ink/70 hover:bg-parchment-dim"
        >
          {copied ? "Copied!" : "Copy visit code"}
        </button>

        <p className="mt-8 max-w-sm mx-auto text-sm text-ink/50">
          Present this invitation pass to the hostel guard when you arrive.
        </p>
      </div>
    </div>
  );
}
