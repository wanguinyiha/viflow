"use client";

import { useEffect, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import PageHeader from "@/components/ui/PageHeader";
import DataTable, { type Column } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import FilterBar from "@/components/ui/FilterBar";
import { Select } from "@/components/ui/FormField";
import EmptyState from "@/components/ui/EmptyState";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import { useLoadError } from "@/lib/use-load-error";
import type { Visit } from "@/lib/types";
import { formatDate, formatTime } from "@/lib/hostel-time";

export default function VisitHistoryPage() {
  const { user: profile, loading: authLoading } = useAuth();
  const showLoadError = useLoadError();
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  useEffect(() => {
    async function load() {
      if (!profile) return;

      setVisits((await fetchJson<{ data: Visit[] }>("/api/resident/data?type=history")).data);
      setLoading(false);
    }
    load().catch(showLoadError);
  }, [profile, showLoadError]);

  const filtered = visits.filter((v) => {
    if (statusFilter && v.status !== statusFilter) return false;
    return true;
  });

  const columns: Column<Visit>[] = [
    { key: "created_at", label: "Date", render: (row) => formatDate(row.created_at), sortable: true },
    { key: "visitor", label: "Visitor", render: (row) => row.visitor?.full_name ?? "—" },
    { key: "room", label: "Room", render: (row) => (row.room ? `Block ${row.room.block} — Room ${row.room.room_number.replace(/^[AB]-/, "")}` : "—") },
    { key: "checked_in_at", label: "Check In", render: (row) => row.checked_in_at ? formatTime(row.checked_in_at) : "—" },
    { key: "checked_out_at", label: "Check Out", render: (row) => row.checked_out_at ? formatTime(row.checked_out_at) : "—" },
    { key: "status", label: "Status", render: (row) => <StatusBadge status={row.status} type="visit" /> },
  ];

  if (authLoading || loading || !profile) {
    return (
      <DashboardShell role="resident" roleLabel="Resident" personName="Loading…">
        <div className="h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="resident" roleLabel="Resident" personName={profile.full_name}>
      <PageHeader title="Visit History" description="All past and current visits." />

      <div className="mt-6">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by visitor…"
          filters={
            <Select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-auto">
              <option value="">All statuses</option>
              <option value="authorized">Expected</option>
              <option value="checked_in">Active</option>
              <option value="checked_out">Completed</option>
              <option value="denied">Denied</option>
            </Select>
          }
        />
      </div>

      <div className="mt-6">
        {filtered.length === 0 ? (
          <EmptyState title="No visits yet" description="Visit history will appear here." />
        ) : (
          <DataTable columns={columns} data={filtered} search={search} />
        )}
      </div>
    </DashboardShell>
  );
}
