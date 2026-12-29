"use client";

import { useEffect, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import PageHeader from "@/components/ui/PageHeader";
import DataTable, { type Column } from "@/components/ui/DataTable";
import FilterBar from "@/components/ui/FilterBar";
import SlideOver from "@/components/ui/SlideOver";
import Pagination from "@/components/ui/Pagination";
import { Input, Select } from "@/components/ui/FormField";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import { useLoadError } from "@/lib/use-load-error";
import type { Profile } from "@/lib/types";
import { formatDateTime } from "@/lib/hostel-time";


const PAGE_SIZE = 25;

interface AuditResult {
  logs: AuditLogRow[];
  total: number;
  actions: string[];
}

interface AuditLogRow {
  id: string;
  user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
  user: Profile | null;
}

function formatAction(action: string): string {
  return action.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function AuditLogsPage() {
  const { user: profile, loading: authLoading } = useAuth();
  const showLoadError = useLoadError();
  const [result, setResult] = useState<AuditResult | null>(null);
  const [filters, setFilters] = useState({ q: "", action: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<AuditLogRow | null>(null);

  useEffect(() => {
    if (authLoading || !profile) return;
    const stop = new AbortController();
    // Waits until someone stops typing.
    const timer = setTimeout(() => {
      const query = new URLSearchParams({
        type: "audit",
        ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)),
        limit: String(PAGE_SIZE),
        offset: String((page - 1) * PAGE_SIZE),
      });
      fetchJson<AuditResult>(`/api/admin/data?${query}`).then(
        (data) => !stop.signal.aborted && setResult(data),
        (error) => !stop.signal.aborted && showLoadError(error)
      );
    }, 250);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [authLoading, profile, filters, page, showLoadError]);

  function change(part: Partial<typeof filters>) {
    setFilters({ ...filters, ...part });
    setPage(1);
  }

  const columns: Column<AuditLogRow>[] = [
    {
      key: "created_at",
      label: "Time",
      render: (row) => formatDateTime(row.created_at),
    },
    {
      key: "action",
      label: "Action",
      render: (row) => (
        <span className="inline-flex items-center rounded-full border border-ink/10 bg-ink/5 px-2 py-0.5 text-xs font-medium text-ink">
          {formatAction(row.action)}
        </span>
      ),
    },
    {
      key: "entity",
      label: "Entity",
      render: (row) => (
        <span className="text-ink/70">
          {row.entity_type}
          {row.entity_id && (
            <span className="ml-1 font-mono text-xs text-ink/65">
              {row.entity_id.slice(0, 8)}...
            </span>
          )}
        </span>
      ),
    },
    {
      key: "user",
      label: "User",
      render: (row) => row.user?.full_name ?? "System",
    },
    {
      key: "ip_address",
      label: "IP",
      render: (row) => (
        <span className="font-mono text-xs text-ink/65">{row.ip_address || "\u2014"}</span>
      ),
    },
  ];

  if (authLoading || !result || !profile) {
    return (
      <DashboardShell role="admin" roleLabel="Administrator" personName="Loading...">
        <div className="h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="admin" roleLabel="Administrator" personName={profile.full_name}>
      <PageHeader title="Audit Logs" description="System security and audit trail." />

      <div className="mt-6">
        <FilterBar
          search={filters.q}
          onSearchChange={(q) => change({ q })}
          searchPlaceholder="Search by person, action or address…"
          filters={
            <>
              <Select
                aria-label="Filter by action"
                value={filters.action}
                onChange={(e) => change({ action: e.target.value })}
                className="w-auto!"
              >
                <option value="">All actions</option>
                {result.actions.map((action) => (
                  <option key={action} value={action}>
                    {formatAction(action)}
                  </option>
                ))}
              </Select>
              {(["from", "to"] as const).map((side) => (
                <label key={side} className="flex items-center gap-2 text-sm text-ink/70">
                  {side === "from" ? "From" : "To"}
                  <Input
                    type="date"
                    value={filters[side]}
                    onChange={(e) => change({ [side]: e.target.value })}
                    className="w-auto!"
                  />
                </label>
              ))}
            </>
          }
        />
      </div>

      <div className="mt-6">
        <DataTable
          columns={columns}
          data={result.logs}
          pageSize={PAGE_SIZE}
          onRowClick={(row) => setSelectedLog(row)}
          emptyMessage="Nothing matches your search."
        />
        <p role="status" className="my-3 text-sm text-ink/65">
          {result.total} {result.total === 1 ? "entry" : "entries"}
        </p>
        <Pagination page={page} totalPages={Math.ceil(result.total / PAGE_SIZE)} onPageChange={setPage} />
      </div>

      <SlideOver
        open={!!selectedLog}
        onClose={() => setSelectedLog(null)}
        title="Audit Log Details"
      >
        {selectedLog && (
          <div className="space-y-6">
            <div className="rounded-card border border-ink/10 bg-paper-dim p-4">
              <h3 className="font-display text-sm text-ink/65 uppercase tracking-wide">Action</h3>
              <p className="mt-1 font-mono text-lg text-ink">{formatAction(selectedLog.action)}</p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <h3 className="text-sm text-ink/65">Time</h3>
                <p className="mt-1 font-medium text-ink">
                  {formatDateTime(selectedLog.created_at)}
                </p>
              </div>
              <div>
                <h3 className="text-sm text-ink/65">User</h3>
                <p className="mt-1 font-medium text-ink">
                  {selectedLog.user?.full_name ?? "System"}
                </p>
              </div>
              <div>
                <h3 className="text-sm text-ink/65">Entity Type</h3>
                <p className="mt-1 font-medium text-ink">{selectedLog.entity_type}</p>
              </div>
              <div>
                <h3 className="text-sm text-ink/65">Entity ID</h3>
                <p className="mt-1 font-mono text-xs text-ink/65">
                  {selectedLog.entity_id ?? "\u2014"}
                </p>
              </div>
              <div>
                <h3 className="text-sm text-ink/65">IP Address</h3>
                <p className="mt-1 font-mono text-sm text-ink">
                  {selectedLog.ip_address ?? "\u2014"}
                </p>
              </div>
              <div>
                <h3 className="text-sm text-ink/65">Log ID</h3>
                <p className="mt-1 font-mono text-xs text-ink/65">{selectedLog.id}</p>
              </div>
            </div>

            {selectedLog.details && Object.keys(selectedLog.details).length > 0 && (
              <div className="border-t border-ink/10 pt-4">
                <h3 className="text-sm text-ink/65">Details</h3>
                <pre className="mt-2 overflow-x-auto rounded-card border border-ink/10 bg-ink/5 p-3 font-mono text-xs text-ink/70 whitespace-pre-wrap">
                  {JSON.stringify(selectedLog.details, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </SlideOver>
    </DashboardShell>
  );
}
