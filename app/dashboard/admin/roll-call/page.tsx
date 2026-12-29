"use client";

import { useEffect, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import LateBadge from "@/components/LateBadge";
import EmptyState from "@/components/ui/EmptyState";
import PageHeader from "@/components/ui/PageHeader";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import { formatDateTime, formatTime } from "@/lib/hostel-time";
import { roomLabel } from "@/lib/room-label";
import { useLoadError } from "@/lib/use-load-error";

interface PersonInside {
  id: string;
  name: string;
  phone: string | null;
  host_name: string;
  host_phone: string | null;
  block: string;
  room_number: string;
  since: string;
  leave_by: string;
}
interface RollCall {
  visitors: PersonInside[];
  deliveries: PersonInside[];
  resident_count: number;
}

const REFRESH_MS = 30_000;
const fetchRollCall = () => fetchJson<RollCall>("/api/admin/roll-call");

function Phone({ number }: { number: string | null }) {
  if (!number) return null;
  return (
    <a href={`tel:${number.replace(/[^\d+]/g, "")}`} className="focus-ring block text-xs text-azure-dark hover:underline">
      {number}
    </a>
  );
}

export default function RollCallPage() {
  const { user: profile } = useAuth();
  const showLoadError = useLoadError();
  const [list, setList] = useState<{ data: RollCall; at: number } | null>(null);
  const [outdated, setOutdated] = useState(false);

  useEffect(() => {
    const show = (data: RollCall) => {
      setList({ data, at: Date.now() });
      setOutdated(false);
    };
    fetchRollCall().then(show, showLoadError);
    // Later failures keep the list on screen: in an emergency it is still useful.
    const timer = setInterval(() => fetchRollCall().then(show, () => setOutdated(true)), REFRESH_MS);
    return () => clearInterval(timer);
  }, [showLoadError]);

  const people = list && [
    ...list.data.visitors.map((person) => ({ ...person, isCourier: false })),
    ...list.data.deliveries.map((person) => ({ ...person, isCourier: true })),
  ];

  return (
    <DashboardShell role="admin" roleLabel="Administrator" personName={profile?.full_name ?? "Admin"}>
      <PageHeader
        title="Roll call"
        description="Everyone who may be in the building right now."
        action={
          <a
            href="/api/admin/roll-call?format=csv"
            download
            className="focus-ring rounded-card bg-azure px-4 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-strong"
          >
            Download list
          </a>
        }
      />

      {!list || !people ? (
        <div className="mt-6 h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      ) : (
        <>
          <p className="mt-6 text-ink/80">
            <strong className="text-ink">{list.data.visitors.length}</strong>{" "}
            {list.data.visitors.length === 1 ? "visitor" : "visitors"} and{" "}
            <strong className="text-ink">{list.data.deliveries.length}</strong>{" "}
            {list.data.deliveries.length === 1 ? "courier" : "couriers"} inside.{" "}
            <strong className="text-ink">{list.data.resident_count}</strong>{" "}
            {list.data.resident_count === 1 ? "resident lives" : "residents live"} here; the system
            does not know who is at home. The download lists everyone.
          </p>
          {outdated ? (
            <p role="alert" className="mt-3 rounded-card border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              The list could not be updated. It was right at {formatTime(list.at)}.
            </p>
          ) : (
            <p className="mt-1 text-sm text-ink/65">Updated at {formatTime(list.at)}, every 30 seconds.</p>
          )}

          <div className="mt-6">
            {people.length === 0 ? (
              <EmptyState title="Nobody inside" description="No visitors or couriers are inside." />
            ) : (
              <div className="overflow-x-auto rounded-card border border-ink/15">
                <table className="w-full min-w-[640px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-ink/15 bg-paper-dim text-sm text-ink/65">
                      <th className="px-4 py-3 font-medium">Person</th>
                      <th className="px-4 py-3 font-medium">Room</th>
                      <th className="px-4 py-3 font-medium">Visiting</th>
                      <th className="px-4 py-3 font-medium">Inside since</th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((v) => (
                      <tr key={v.id} className="border-b border-ink/5 align-top last:border-b-0">
                        <td className="px-4 py-3">
                          <p className="font-medium text-ink">
                            {v.name}
                            {v.isCourier && <span className="font-normal text-ink/65"> · Delivery</span>}
                          </p>
                          <Phone number={v.phone} />
                        </td>
                        <td className="px-4 py-3 text-ink/80">{roomLabel(v)}</td>
                        <td className="px-4 py-3 text-ink/80">
                          {v.host_name}
                          <Phone number={v.host_phone} />
                        </td>
                        <td className="px-4 py-3 text-sm text-ink/80">
                          <p>{formatDateTime(v.since)}</p>
                          <LateBadge leaveBy={v.leave_by} now={list.at} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </DashboardShell>
  );
}
