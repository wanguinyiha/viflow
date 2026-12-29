"use client";

import { useEffect, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import PageHeader from "@/components/ui/PageHeader";
import DataTable, { type Column } from "@/components/ui/DataTable";
import FilterBar from "@/components/ui/FilterBar";
import { Select } from "@/components/ui/FormField";
import SlideOver from "@/components/ui/SlideOver";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchAdminRows } from "@/lib/admin-rows";
import { useLoadError } from "@/lib/use-load-error";
import Image from "next/image";
import { formatDate, formatDateTime } from "@/lib/hostel-time";

interface VerificationRow {
  id: string;
  visit_id: string;
  visitor_id: string;
  verified_by: string | null;
  status: string;
  method: string | null;
  notes: string | null;
  created_at: string;
  visit?: {
    status: string;
  } | null;
  visitor?: {
    full_name: string;
    email: string;
    photo_url: string | null;
  } | null;
  verifier?: {
    full_name: string;
  } | null;
}

async function fetchVerificationRows(): Promise<VerificationRow[]> {
  return await fetchAdminRows<VerificationRow>("verifications", "verifications");
}

export default function VerificationsPage() {
  const { user: profile, loading: authLoading } = useAuth();
  const showLoadError = useLoadError();
  const [verifications, setVerifications] = useState<VerificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");

  const [selectedVerification, setSelectedVerification] =
    useState<VerificationRow | null>(null);

  useEffect(() => {
    if (authLoading || !profile) return;
    async function fetchInitialVerifications() {
      await fetchVerificationRows().then(setVerifications, showLoadError);
      setLoading(false);
    }
    fetchInitialVerifications();
  }, [authLoading, profile, showLoadError]);

  const filtered = verifications.filter((v) =>
    statusFilter ? v.status === statusFilter : true
  );

  const columns: Column<VerificationRow>[] = [
    {
      key: "visitor_id",
      label: "Visitor",
      render: (row) => row.visitor?.full_name ?? "\u2014",
    },
    {
      key: "status",
      label: "Status",
      render: (row) => (
        <StatusBadge status={row.status} type="verification" />
      ),
    },
    {
      key: "method",
      label: "Method",
      render: (row) =>
        row.method ? (
          <span className="capitalize">{row.method}</span>
        ) : (
          "\u2014"
        ),
    },
    {
      key: "verified_by",
      label: "Verified By",
      render: (row) => row.verifier?.full_name ?? "\u2014",
    },
    {
      key: "created_at",
      label: "Date",
      render: (row) => formatDate(row.created_at),
      sortable: true,
    },
  ];

  if (authLoading || loading || !profile) {
    return (
      <DashboardShell role="admin" roleLabel="Administrator" personName="Loading…">
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-14 animate-pulse rounded-card border border-ink/10 bg-paper-dim"
            />
          ))}
        </div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="admin" roleLabel="Administrator" personName={profile.full_name}>
      <PageHeader
        title="Verifications"
        description="Monitor visitor verification activity."
      />

      <div className="mt-6">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by visitor or visit code…"
          filters={
            <Select aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-auto!"
            >
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </Select>
          }
        />
      </div>

      <div className="mt-6">
        <DataTable
          columns={columns}
          data={filtered}
          search={search}
          onRowClick={(row) => setSelectedVerification(row)}
        />
      </div>

      <SlideOver
        open={!!selectedVerification}
        onClose={() => setSelectedVerification(null)}
        title="Verification Details"
      >
        {selectedVerification && (
          <div className="space-y-6">
            <div>
              <StatusBadge
                status={selectedVerification.status}
                type="verification"
              />
            </div>

            <div className="border-t border-ink/10 pt-4">
              <h3 className="font-display text-lg text-ink">Visitor</h3>
              <div className="mt-3 space-y-3">
                <div className="flex items-center gap-4">
                  {selectedVerification.visitor?.photo_url ? (
                    <Image
                      src={selectedVerification.visitor.photo_url}
                      unoptimized
                      alt={selectedVerification.visitor.full_name}
                      width={56} height={56}
                      className="h-14 w-14 rounded-full object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-ink/10 text-xl font-medium text-ink">
                      {selectedVerification.visitor?.full_name?.charAt(0) ?? "?"}
                    </div>
                  )}
                  <div>
                    <p className="font-display text-lg text-ink">
                      {selectedVerification.visitor?.full_name ?? "\u2014"}
                    </p>
                    <p className="text-sm text-ink/65">
                      {selectedVerification.visitor?.email ?? "\u2014"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t border-ink/10 pt-4">
              <h3 className="font-display text-lg text-ink">Visit</h3>
              <div className="mt-3 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-ink/65">Visit Status</span>
                  <p className="font-medium text-ink capitalize">
                    {selectedVerification.visit?.status?.replace(/_/g, " ") ?? "\u2014"}
                  </p>
                </div>
              </div>
            </div>

            <div className="border-t border-ink/10 pt-4">
              <h3 className="font-display text-lg text-ink">Verification</h3>
              <div className="mt-3 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-ink/65">Method</span>
                  <p className="font-medium text-ink capitalize">
                    {selectedVerification.method ?? "\u2014"}
                  </p>
                </div>
                <div>
                  <span className="text-ink/65">Verified By</span>
                  <p className="font-medium text-ink">
                    {selectedVerification.verifier?.full_name ?? "\u2014"}
                  </p>
                </div>
                <div className="col-span-2">
                  <span className="text-ink/65">Notes</span>
                  <p className="font-medium text-ink">
                    {selectedVerification.notes ?? "\u2014"}
                  </p>
                </div>
              </div>
            </div>

            <div className="border-t border-ink/10 pt-4">
              <div className="text-sm">
                <span className="text-ink/65">Date</span>
                <p className="font-medium text-ink">
                  {formatDateTime(selectedVerification.created_at)}
                </p>
              </div>
            </div>
          </div>
        )}
      </SlideOver>
    </DashboardShell>
  );
}