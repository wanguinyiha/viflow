import QRCode from "./QRCode";
import { formatDate, formatDateTime, formatTime, hostelDay } from "@/lib/hostel-time";

/** Everything a visitor shows at the gate, readable at arm's length. */
export default function VisitorPass({
  visitorName,
  residentName,
  hostel,
  room,
  visitStart,
  validUntil,
  visitingHours,
  visitCode,
}: {
  visitorName: string;
  residentName: string;
  hostel: string;
  room: string;
  visitStart: string;
  validUntil: string;
  visitingHours: string | null;
  visitCode: string;
}) {
  const over = new Date(validUntil) <= new Date();
  const sameDay = hostelDay(visitStart) === hostelDay(validUntil);
  const details = [
    ["Visiting", residentName],
    ["Room", room],
    ["Valid from", formatDateTime(visitStart)],
    ["Valid until", sameDay ? formatTime(validUntil) : formatDateTime(validUntil)],
    ["Visiting hours", visitingHours],
  ];

  return (
    <article
      aria-label="Visitor pass"
      className="w-full max-w-sm overflow-hidden rounded-card border border-ink/15 bg-paper-dim text-left shadow-lg"
    >
      <header className="flex items-start justify-between gap-3 bg-navy px-6 py-5 text-on-navy">
        <div>
          <p className="text-sm text-on-navy/75">{hostel}</p>
          <h1 className="mt-1 font-display text-2xl">{visitorName}</h1>
          <p className="mt-1 text-sm text-on-navy/75">{formatDate(visitStart)}</p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${
            over ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {over ? "Expired" : "Registered"}
        </span>
      </header>
      <div className="flex flex-col items-center px-6 py-6">
        <QRCode value={visitCode} size={168} level="M" />
        <p className="mt-4 text-sm text-ink/65">Show this code to the guard</p>
        <p className="mt-1 font-mono text-3xl font-bold tracking-wider text-ink">{visitCode}</p>
      </div>
      <dl className="space-y-2 border-t border-dashed border-ink/20 px-6 py-5 text-sm">
        {details.map(
          ([label, value]) =>
            value && (
              <div key={label} className="flex justify-between gap-4">
                <dt className="text-ink/65">{label}</dt>
                <dd className="text-right font-medium text-ink">{value}</dd>
              </div>
            )
        )}
      </dl>
    </article>
  );
}
