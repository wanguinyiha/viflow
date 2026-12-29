import type { InvitationStatus, VisitStatus, VerificationStatus } from "@/lib/types";

/** Green = fine, amber = waiting, red = no entry, grey = over. Nothing else uses these colours. */
const good = "border-emerald-200 bg-emerald-50 text-emerald-800";
const waiting = "border-amber-200 bg-amber-50 text-amber-900";
const bad = "border-red-200 bg-red-50 text-red-800";
const over = "border-slate-200 bg-slate-100 text-slate-700";
const plain = "border-blue-200 bg-blue-50 text-blue-800";

const styles: {
  invitation: Record<InvitationStatus, string>;
  visit: Record<VisitStatus, string>;
  verification: Record<VerificationStatus, string>;
  role: Record<string, string>;
} = {
  invitation: { pending: waiting, accepted: good, declined: bad, expired: bad, cancelled: bad },
  visit: {
    pending: waiting,
    authorized: waiting,
    checked_in: good,
    checked_out: over,
    cancelled: bad,
    expired: bad,
    denied: bad,
  },
  verification: { pending: waiting, verified: good, rejected: bad },
  role: { visitor: plain, resident: plain, guard: plain, admin: plain },
};

const visitLabels: Record<string, string> = {
  checked_in: "Active",
  authorized: "Expected",
  checked_out: "Completed",
};

export function StatusBadge({
  status,
  type = "visit",
}: {
  status: string;
  type?: "invitation" | "visit" | "verification" | "role";
}) {
  const style = (styles[type] as Record<string, string>)[status] ?? over;
  const label = (type === "visit" && visitLabels[status]) || status.replace(/_/g, " ");

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 font-mono text-xs uppercase ${style}`}
    >
      {label}
    </span>
  );
}
