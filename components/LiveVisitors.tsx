"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import EmptyState from "@/components/ui/EmptyState";
import { fetchJson } from "@/lib/fetch-json";
import { formatDate, formatTime, hostelDay } from "@/lib/hostel-time";
import { useLoadError } from "@/lib/use-load-error";
import { useRefresh } from "@/lib/use-refresh";

interface LiveVisitor {
  invitation_id: string;
  name: string;
  /** "invited" until they register; then the status of their visit. */
  status: "invited" | "authorized" | "checked_in" | "checked_out";
  visit_start: string;
  checked_in_at: string | null;
  checked_out_at: string | null;
}

function progress(visitor: LiveVisitor): string {
  const day = visitor.visit_start;
  const when = hostelDay(day) === hostelDay() ? "today" : `on ${formatDate(day)}`;
  switch (visitor.status) {
    case "invited":
      return `Has not registered yet, invited for ${when.replace(/^on /, "")}`;
    case "authorized":
      return `Registered, expected ${when}`;
    case "checked_in":
      return `Inside since ${formatTime(visitor.checked_in_at!)}`;
    case "checked_out":
      return `Left at ${formatTime(visitor.checked_out_at!)}`;
  }
}

const fetchVisitors = async () =>
  (await fetchJson<{ data: LiveVisitor[] }>("/api/resident/data?type=live")).data;

/** Where each of a resident's current visitors is, kept up to date by itself. */
export default function LiveVisitors() {
  const showLoadError = useLoadError();
  const [visitors, setVisitors] = useState<LiveVisitor[] | null>(null);
  useEffect(() => {
    fetchVisitors().then(setVisitors, showLoadError);
  }, [showLoadError]);
  // A failed refresh keeps the last known state; the next one tries again.
  useRefresh(
    useCallback(() => void fetchVisitors().then(setVisitors, () => {}), []),
    20_000
  );

  return (
    <section aria-labelledby="live-visitors" className="mt-10">
      <h2 id="live-visitors" className="font-display text-xl text-ink">Your visitors now</h2>
      {visitors === null ? (
        <div className="mt-4 h-24 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      ) : visitors.length === 0 ? (
        <div className="mt-4">
          <EmptyState title="Nobody is on the way" description="People you invite appear here until they leave." />
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-ink/10 rounded-card border border-ink/15 bg-paper-dim">
          {visitors.map((visitor) => (
            <li key={visitor.invitation_id}>
              <Link
                href={`/dashboard/resident/invitations/${visitor.invitation_id}`}
                className="focus-ring flex items-center justify-between gap-4 px-5 py-4 hover:bg-ink/5"
              >
                <span>
                  <span className="block font-medium text-ink">{visitor.name}</span>
                  <span className="block text-sm text-ink/65">{progress(visitor)}</span>
                </span>
                {visitor.status === "invited" ? (
                  <StatusBadge status="pending" type="invitation" />
                ) : (
                  <StatusBadge status={visitor.status} />
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
