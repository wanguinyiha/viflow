"use client";

import { useEffect, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import LateBadge from "@/components/LateBadge";
import DataTable, { type Column } from "@/components/ui/DataTable";
import FilterBar from "@/components/ui/FilterBar";
import PageHeader from "@/components/ui/PageHeader";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import { formatDateTime } from "@/lib/hostel-time";
import { DELIVERY_RECORD_DAYS } from "@/lib/policy";
import { roomLabel } from "@/lib/room-label";
import { useLoadError } from "@/lib/use-load-error";

interface Row {
  id: string;
  courier_name: string;
  company: string | null;
  phone: string | null;
  plate: string | null;
  entered_at: string;
  leave_by: string;
  left_at: string | null;
  resident_name: string;
  block: string;
  room_number: string;
}

export default function AdminDeliveriesPage() {
  const { user: profile } = useAuth();
  const showLoadError = useLoadError();
  const [list, setList] = useState<{ rows: Row[]; at: number } | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    fetchJson<{ deliveries: Row[] }>("/api/admin/deliveries").then(
      ({ deliveries }) => setList({ rows: deliveries, at: Date.now() }),
      showLoadError
    );
  }, [showLoadError]);

  const wanted = search.trim().toLowerCase();
  const rows = list?.rows.filter((row) =>
    [row.courier_name, row.company, row.phone, row.plate, row.resident_name, roomLabel(row)].some(
      (value) => value?.toLowerCase().includes(wanted)
    )
  );
  const columns: Column<Row>[] = [
    {
      key: "courier_name",
      label: "Courier",
      render: (row) => [row.courier_name, row.company].filter(Boolean).join(" · "),
    },
    {
      key: "phone",
      label: "Phone and car",
      render: (row) => [row.phone, row.plate].filter(Boolean).join(" · ") || "—",
    },
    { key: "resident_name", label: "For", render: (row) => `${row.resident_name}, ${roomLabel(row)}` },
    { key: "entered_at", label: "In", render: (row) => formatDateTime(row.entered_at) },
    {
      key: "left_at",
      label: "Out",
      render: (row) =>
        row.left_at ? (
          formatDateTime(row.left_at)
        ) : (
          <>
            Inside <LateBadge leaveBy={row.leave_by} now={list!.at} />
          </>
        ),
    },
  ];

  return (
    <DashboardShell role="admin" roleLabel="Administrator" personName={profile?.full_name ?? "Admin"}>
      <PageHeader
        title="Deliveries"
        description={`Couriers the guards let in. Records are deleted after ${DELIVERY_RECORD_DAYS} days.`}
      />
      {rows ? (
        <div className="mt-6 space-y-6">
          <FilterBar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Courier, company, resident or room"
          />
          <DataTable columns={columns} data={rows} />
        </div>
      ) : (
        <div className="mt-6 h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      )}
    </DashboardShell>
  );
}
