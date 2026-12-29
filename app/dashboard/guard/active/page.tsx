"use client";

import { useEffect, useState, useMemo } from "react";
import DashboardShell from "@/components/DashboardShell";
import LateBadge from "@/components/LateBadge";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import FilterBar from "@/components/ui/FilterBar";
import { showToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import { recordGateAction, waitingStatuses } from "@/lib/gate-queue";
import { useLoadError } from "@/lib/use-load-error";
import type { Visit } from "@/lib/types";
import { formatDateTime, formatTime, hostelDay } from "@/lib/hostel-time";
import { bareRoomNumber, roomLabel } from "@/lib/room-label";

type ActiveVisit = Visit & { leave_by: string };

/** The date only matters for someone who did not come in today. */
const since = (at: string, now: number) =>
  hostelDay(at) === hostelDay(now) ? formatTime(at) : formatDateTime(at);

function duration(from: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - new Date(from).getTime()) / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export default function ActiveVisitorsPage() {
  const { user: profile, loading: authLoading } = useAuth();
  const showLoadError = useLoadError();
  const [visits, setVisits] = useState<ActiveVisit[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Refresh the "duration" column once a minute instead of calling Date.now() during render.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (authLoading || !profile) return;

    async function load() {
      const { data } = await fetchJson<{ data: ActiveVisit[] }>("/api/guard/data?type=active");
      // The server has not heard yet of check-outs waiting on this device.
      const waiting = waitingStatuses();
      setVisits(data.filter((visit) => waiting.get(visit.id) !== "checked_out"));
      setLoading(false);
    }
    load().catch(showLoadError);
  }, [authLoading, profile, showLoadError]);

  async function handleCheckOut(visitId: string, code: string) {
    if (!profile) return;

    const outcome = await recordGateAction({
      action: "check_out",
      visitId,
      code,
      guardId: profile.id,
    });
    if (outcome.kind === "refused") {
      showToast(outcome.message, "error");
      return;
    }

    setVisits((prev) => prev.filter((v) => v.id !== visitId));
    showToast(outcome.kind === "saved" ? "Visitor checked out." : "Visitor checked out, saved on this device.");
  }

  const filteredVisits = useMemo(() => {
    if (!search.trim()) return visits;
    const q = search.toLowerCase();
    return visits.filter((v) => {
      const visitorName = v.visitor?.full_name?.toLowerCase() ?? "";
      const visitorEmail = v.visitor?.email?.toLowerCase() ?? "";
      const residentName = v.resident?.full_name?.toLowerCase() ?? "";
      const roomBlock = v.room ? `block ${v.room.block}` : "";
      const roomNumber = v.room ? `room ${bareRoomNumber(v.room.block, v.room.room_number)}` : "";
      return visitorName.includes(q) || visitorEmail.includes(q) || residentName.includes(q) || roomBlock.includes(q) || roomNumber.includes(q);
    });
  }, [visits, search]);

  if (authLoading || loading || !profile) {
    return (
      <DashboardShell role="guard" roleLabel="Guard" personName="Loading…">
        <div className="h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="guard" roleLabel="Guard" personName={profile.full_name}>
      <PageHeader title="Active Visitors" description="Visitors currently inside the hostel." />

      <div className="mt-8">
        <FilterBar search={search} onSearchChange={setSearch} searchPlaceholder="Search by visitor, resident, or room..." />

        {filteredVisits.length === 0 ? (
          <EmptyState title={search ? "No matching visitors" : "No visitors inside"} description={search ? "No visitors match your search." : "No visitors are currently checked in."} />
        ) : (
          <div className="overflow-x-auto rounded-card border border-ink/15">
            <table className="w-full min-w-[600px] border-collapse text-left">
              <thead>
                <tr className="border-b border-ink/15 bg-paper-dim text-sm text-ink/65">
                  <th className="px-4 py-3 font-medium">Visitor</th>
                  <th className="px-4 py-3 font-medium">Resident</th>
                  <th className="px-4 py-3 font-medium">Room</th>
                  <th className="px-4 py-3 font-medium">Check-in</th>
                  <th className="px-4 py-3 font-medium">Duration</th>
                  <th className="px-4 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {filteredVisits.map((v) => (
                  <tr key={v.id} className="border-b border-ink/5 last:border-b-0">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-ink/10 text-xs font-medium text-ink">
                          {v.visitor?.full_name?.charAt(0) ?? "?"}
                        </div>
                        <div>
                          <p className="font-medium text-ink">{v.visitor?.full_name ?? "—"}</p>
                          <p className="text-xs text-ink/65">{v.visitor?.email}</p>
                          <LateBadge leaveBy={v.leave_by} now={now} />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[15px] text-ink/70">{v.resident?.full_name ?? "—"}</td>
                    <td className="px-4 py-3 text-[15px] text-ink/70">
                      {v.room ? roomLabel(v.room) : "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-sm text-ink/70">
                      {v.checked_in_at ? since(v.checked_in_at, now) : "—"}
                    </td>
                    <td className="px-4 py-3 text-sm text-ink/65">
                      {v.checked_in_at ? duration(v.checked_in_at, now) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => handleCheckOut(v.id, v.visit_code)}
                        className="focus-ring rounded-card bg-navy px-3 py-1.5 text-xs font-medium text-on-navy hover:bg-navy-light"
                      >
                        Check Out
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
