"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import PageHeader from "@/components/ui/PageHeader";
import StatCard from "@/components/ui/StatCard";
import DataTable, { type Column } from "@/components/ui/DataTable";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import Sparkline from "@/components/charts/Sparkline";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import type { Visit } from "@/lib/types";
import { formatDate } from "@/lib/hostel-time";

const AreaTrend = dynamic(() => import("@/components/charts/AreaTrend"), { ssr: false });
const BarSeries = dynamic(() => import("@/components/charts/BarSeries"), { ssr: false });
const Donut = dynamic(() => import("@/components/charts/Donut"), { ssr: false });

type RecentVisit = Visit & { visitor_name?: string };

interface StatsData {
  totalVisitors: number;
  totalResidents: number;
  totalGuards: number;
  activeVisits: number;
  todaysVisits: number;
  pendingInvitations: number;
  roomsOccupied: number;
  totalRooms: number;
}

interface Analytics {
  days: number;
  series: { date: string; visits: number; invitations: number; checkIns: number }[];
  hourly: { hour: number; count: number }[];
  visitBreakdown: { status: string; count: number }[];
  invitationBreakdown: { status: string; count: number }[];
  totals: { visits: number; invitations: number; checkIns: number };
  occupancy: { occupied: number; total: number };
}

const RANGE_OPTIONS = [7, 30, 90] as const;

function humanize(status: string) {
  return status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function dayLabel(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function ChartPanel({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="glass rounded-card p-5">
      <h3 className="font-display text-lg text-ink">{title}</h3>
      {subtitle && <p className="mt-0.5 text-xs text-ink/65">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </div>
  );
}

function ChartSkeleton({ height = 240 }: { height?: number }) {
  return (
    <div
      className="animate-pulse rounded-2xl bg-ink/5"
      style={{ height }}
      aria-hidden="true"
    />
  );
}

export default function ReportsPage() {
  const { user: profile, loading: authLoading } = useAuth();
  const [stats, setStats] = useState<StatsData | null>(null);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [chartsReady, setChartsReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (authLoading || !profile) return;
    let cancelled = false;
    async function load() {
      try {
        const [statsData, visitsData, analyticsData] = await Promise.all([
          fetchJson<StatsData>("/api/admin/data?type=stats"),
          fetchJson<{ visits?: Visit[] }>("/api/admin/data?type=visits"),
          fetchJson<Analytics>(`/api/admin/data?type=analytics&days=${days}`),
        ]);
        if (cancelled) return;
        setStats(statsData);
        setVisits(visitsData.visits ?? []);
        setAnalytics(analyticsData);
      } catch {
        if (!cancelled) setFailed(true);
      }
      if (!cancelled) {
        setLoading(false);
        setChartsReady(true);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [authLoading, profile, days, attempt]);

  function retry() {
    setFailed(false);
    setLoading(true);
    setAttempt((n) => n + 1);
  }

  const recentVisits = useMemo<RecentVisit[]>(() => {
    return [...visits]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 10);
  }, [visits]);

  const visitColumns: Column<RecentVisit>[] = [
    {
      key: "visitor_name",
      label: "Visitor",
      render: (row) => row.visitor_name ?? row.visitor?.full_name ?? "—",
    },
    {
      key: "status",
      label: "Status",
      render: (row) => <StatusBadge status={row.status} type="visit" />,
    },
    {
      key: "created_at",
      label: "Date",
      render: (row) => formatDate(row.created_at),
      sortable: true,
    },
  ];

  const trendData = useMemo(
    () =>
      (analytics?.series ?? []).map((d) => ({
        label: dayLabel(d.date),
        visits: d.visits,
        invitations: d.invitations,
        checkIns: d.checkIns,
      })),
    [analytics]
  );

  const last7 = useMemo(() => (analytics?.series ?? []).slice(-7), [analytics]);

  const hourlyData = useMemo(
    () =>
      (analytics?.hourly ?? []).map((h) => ({
        label: String(h.hour).padStart(2, "0"),
        count: h.count,
      })),
    [analytics]
  );

  const visitDonut = useMemo(
    () =>
      (analytics?.visitBreakdown ?? []).map((r) => ({
        name: humanize(r.status),
        value: r.count,
      })),
    [analytics]
  );

  const invitationDonut = useMemo(
    () =>
      (analytics?.invitationBreakdown ?? []).map((r) => ({
        name: humanize(r.status),
        value: r.count,
      })),
    [analytics]
  );

  const hasTrendData = trendData.some((d) => d.visits + d.invitations + d.checkIns > 0);

  if (authLoading || loading || !profile) {
    return (
      <DashboardShell role="admin" roleLabel="Administrator" personName="Loading...">
        <div className="h-96 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
      </DashboardShell>
    );
  }

  if (failed) {
    return (
      <DashboardShell role="admin" roleLabel="Administrator" personName={profile.full_name}>
        <PageHeader
          title="Reports & Analytics"
          description="Visitor trends, check-in patterns and status breakdowns."
        />
        <div className="mt-6">
          <ErrorState
            title="Could not load the reports"
            description="The figures could not be read from the server, so none are shown."
            onRetry={retry}
          />
        </div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="admin" roleLabel="Administrator" personName={profile.full_name}>
      <PageHeader
        title="Reports & Analytics"
        description="Visitor trends, check-in patterns and status breakdowns."
      />

      {/* Range toggle */}
      <div className="mt-6 flex items-center gap-2" role="group" aria-label="Date range">
        <span className="mr-1 text-sm text-ink/65">Range</span>
        {RANGE_OPTIONS.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => setDays(opt)}
            aria-pressed={days === opt}
            className={`press rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
              days === opt
                ? "bg-azure text-white"
                : "border border-ink/10 text-ink/65 hover:border-ink/25 hover:text-ink"
            }`}
          >
            {opt}d
          </button>
        ))}
      </div>

      {/* KPI row with sparklines */}
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={`Visits (${days}d)`}
          value={analytics?.totals.visits ?? 0}
          footer={
            <div className="flex items-center justify-between">
              <span className="text-xs text-ink/65">last 7 days</span>
              <Sparkline data={last7.map((d) => d.visits)} />
            </div>
          }
        />
        <StatCard
          label={`Invitations (${days}d)`}
          value={analytics?.totals.invitations ?? 0}
          footer={
            <div className="flex items-center justify-between">
              <span className="text-xs text-ink/65">last 7 days</span>
              <Sparkline data={last7.map((d) => d.invitations)} />
            </div>
          }
        />
        <StatCard
          label={`Check-ins (${days}d)`}
          value={analytics?.totals.checkIns ?? 0}
          footer={
            <div className="flex items-center justify-between">
              <span className="text-xs text-ink/65">last 7 days</span>
              <Sparkline data={last7.map((d) => d.checkIns)} />
            </div>
          }
        />
        <StatCard
          label="Rooms Occupied"
          value={`${analytics?.occupancy.occupied ?? stats?.roomsOccupied ?? 0}/${
            analytics?.occupancy.total ?? stats?.totalRooms ?? 0
          }`}
          description={`${
            analytics?.occupancy.total
              ? Math.round((analytics.occupancy.occupied / analytics.occupancy.total) * 100)
              : stats?.totalRooms
                ? Math.round(((stats.roomsOccupied ?? 0) / stats.totalRooms) * 100)
                : 0
          }% occupancy`}
        />
      </div>

      <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm text-ink/65">
        {[
          ["Total Visitors", stats?.totalVisitors],
          ["Total Residents", stats?.totalResidents],
          ["Total Guards", stats?.totalGuards],
        ].map(([label, total]) => (
          <div key={label} className="flex gap-2">
            <dt>{label}</dt>
            <dd className="font-mono font-medium text-ink">{total ?? 0}</dd>
          </div>
        ))}
      </dl>

      {/* Trend area chart */}
      <div className="mt-8">
        {!chartsReady ? (
          <ChartSkeleton height={300} />
        ) : !hasTrendData ? (
          <div className="glass rounded-card p-8 text-center">
            <p className="text-sm text-ink/65">
              No activity in the last {days} days — invite someone to get started.
            </p>
          </div>
        ) : (
          <ChartPanel
            title="Activity trend"
            subtitle={`Visits, invitations and check-ins per day · last ${days} days`}
          >
            <div className="mb-3 flex flex-wrap gap-4 text-xs text-ink/65">
              <span className="flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-full" style={{ background: "var(--c-accent)" }} />
                Visits
              </span>
              <span className="flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-full" style={{ background: "#8B5CF6" }} />
                Invitations
              </span>
              <span className="flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-full" style={{ background: "var(--c-success)" }} />
                Check-ins
              </span>
            </div>
            <AreaTrend
              data={trendData}
              series={[
                { key: "visits", name: "Visits" },
                { key: "invitations", name: "Invitations", color: "#8B5CF6" },
                { key: "checkIns", name: "Check-ins", color: "var(--c-success)" },
              ]}
              height={300}
            />
          </ChartPanel>
        )}
      </div>

      {/* Hourly + donuts */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-1">
          <ChartPanel title="Check-ins by hour" subtitle={`Last ${days} days`}>
            {chartsReady ? (
              <BarSeries data={hourlyData} dataKey="count" name="Check-ins" height={240} />
            ) : (
              <ChartSkeleton height={240} />
            )}
          </ChartPanel>
        </div>
        <div>
          <ChartPanel title="Visit status" subtitle={`Last ${days} days`}>
            {chartsReady ? (
              visitDonut.length ? (
                <Donut
                  data={visitDonut}
                  height={240}
                  centerLabel="visits"
                  centerValue={String(analytics?.totals.visits ?? 0)}
                />
              ) : (
                <p className="py-16 text-center text-sm text-ink/65">No visit data.</p>
              )
            ) : (
              <ChartSkeleton height={240} />
            )}
          </ChartPanel>
        </div>
        <div>
          <ChartPanel title="Invitation status" subtitle={`Last ${days} days`}>
            {chartsReady ? (
              invitationDonut.length ? (
                <Donut
                  data={invitationDonut}
                  height={240}
                  centerLabel="invites"
                  centerValue={String(analytics?.totals.invitations ?? 0)}
                />
              ) : (
                <p className="py-16 text-center text-sm text-ink/65">No invitation data.</p>
              )
            ) : (
              <ChartSkeleton height={240} />
            )}
          </ChartPanel>
        </div>
      </div>

      {/* Recent visits */}
      <div className="mt-10">
        <h2 className="font-display text-xl text-ink">Recent Visits</h2>
        <div className="mt-4">
          {recentVisits.length === 0 ? (
            <EmptyState title="No visits yet" description="Recent visits will appear here." />
          ) : (
            <DataTable
              columns={visitColumns}
              data={recentVisits}
              pageSize={10}
              emptyMessage="No visits."
            />
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
