"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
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
import type { Invitation } from "@/lib/types";
import { formatDate } from "@/lib/hostel-time";

export default function InvitationsPage() {
  const router = useRouter();
  const { user: profile, loading: authLoading } = useAuth();
  const showLoadError = useLoadError();
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  useEffect(() => {
    async function load() {
      if (!profile) return;

      setInvitations((await fetchJson<{ data: Invitation[] }>("/api/resident/data?type=invitations")).data);
      setLoading(false);
    }
    load().catch(showLoadError);
  }, [profile, showLoadError]);

  const filtered = invitations.filter((inv) => {
    if (statusFilter && inv.status !== statusFilter) return false;
    return true;
  });

  const columns: Column<Invitation>[] = [
    { key: "visitor_email", label: "Visitor", render: (row) => row.visitor?.full_name || row.visitor_email },
    { key: "status", label: "Status", render: (row) => <StatusBadge status={row.status} type="invitation" /> },
    { key: "visit_start", label: "Arrival Date", render: (row) => formatDate(row.visit_start) },
    { key: "created_at", label: "Created", render: (row) => formatDate(row.created_at) },
    { key: "reason", label: "Reason" },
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
      <PageHeader
        title="Invitations"
        description="All invitations you have created."
        action={
          <Link href="/dashboard/resident/invitations/new" className="focus-ring rounded-card bg-azure px-4 py-2 text-sm font-medium text-on-navy hover:bg-azure-strong">
            New Invitation
          </Link>
        }
      />

      <div className="mt-6">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by visitor name or email…"
          filters={
            <Select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-auto!">
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="accepted">Accepted</option>
              <option value="declined">Declined</option>
              <option value="expired">Expired</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          }
        />
      </div>

      <div className="mt-6">
        {filtered.length === 0 ? (
          <EmptyState
            title="No invitations yet"
            description="Create your first invitation to get started."
            action={
              <Link href="/dashboard/resident/invitations/new" className="focus-ring rounded-card bg-azure px-4 py-2 text-sm font-medium text-on-navy hover:bg-azure-strong">
                Create Invitation
              </Link>
            }
          />
        ) : (
          <DataTable
            columns={columns}
            data={filtered}
            search={search}
            onRowClick={(row) => router.push(`/dashboard/resident/invitations/${row.id}`)}
          />
        )}
      </div>
    </DashboardShell>
  );
}
