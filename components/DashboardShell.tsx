"use client";

import { useState, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/context/AuthContext";
import Logo from "./ui/Logo";
import EmptyState from "./ui/EmptyState";
import ThemeToggle from "./ThemeToggle";

type NavItem = { label: string; href: string };
type NavGroup = { type: "group"; label: string; items: NavItem[] };
type NavSingle = { type: "single"; label: string; href: string };
type NavEntry = NavSingle | NavGroup;

interface Notification {
  id: string;
  title: string;
  message: string;
  kind: string;
  read: boolean;
  link: string | null;
  created_at: string;
}

const navByRole: Record<string, NavEntry[]> = {
  resident: [
    { type: "single", label: "Dashboard", href: "/dashboard/resident" },
    { type: "single", label: "Create Invitation", href: "/dashboard/resident/invitations/new" },
    { type: "single", label: "My Visitors", href: "/dashboard/resident/visitors" },
    { type: "single", label: "Favourite Visitors", href: "/dashboard/resident/favourites" },
    { type: "single", label: "Invitations", href: "/dashboard/resident/invitations" },
    { type: "single", label: "Active Visits", href: "/dashboard/resident/active" },
    { type: "single", label: "Visit History", href: "/dashboard/resident/history" },
    { type: "single", label: "Profile", href: "/dashboard/resident/profile" },
    { type: "single", label: "Settings", href: "/dashboard/resident/settings" },
  ],
  guard: [
    { type: "single", label: "Dashboard", href: "/dashboard/guard" },
    { type: "single", label: "Verify Visitor", href: "/dashboard/guard/verify" },
    { type: "single", label: "Active Visitors", href: "/dashboard/guard/active" },
    { type: "single", label: "Visit Log", href: "/dashboard/guard/log" },
    { type: "single", label: "Activity Review", href: "/dashboard/guard/activity" },
    { type: "single", label: "Profile", href: "/dashboard/guard/profile" },
    { type: "single", label: "Settings", href: "/dashboard/guard/settings" },
  ],
  admin: [
    { type: "single", label: "Dashboard", href: "/dashboard/admin" },
    {
      type: "group",
      label: "People",
      items: [
        { label: "Users", href: "/dashboard/admin/users" },
        { label: "Residents", href: "/dashboard/admin/residents" },
        { label: "Visitors", href: "/dashboard/admin/visitors" },
        { label: "Guards", href: "/dashboard/admin/guards" },
      ],
    },
    { type: "single", label: "Rooms", href: "/dashboard/admin/rooms" },
    {
      type: "group",
      label: "Access",
      items: [
        { label: "Invitations", href: "/dashboard/admin/invitations" },
        { label: "Visits", href: "/dashboard/admin/visits" },
        { label: "Verifications", href: "/dashboard/admin/verifications" },
        { label: "Vehicles", href: "/dashboard/admin/vehicles" },
      ],
    },
    {
      type: "group",
      label: "Security",
      items: [
        { label: "Activity Review", href: "/dashboard/admin/activity" },
        { label: "Audit Logs", href: "/dashboard/admin/audit" },
      ],
    },
    { type: "single", label: "Reports", href: "/dashboard/admin/reports" },
    { type: "single", label: "Settings", href: "/dashboard/admin/settings" },
  ],
  visitor: [
    { type: "single", label: "Dashboard", href: "/dashboard/visitor" },
  ],
};

function timeAgo(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = Math.floor((now - then) / 1000);
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export default function DashboardShell({
  role,
  roleLabel,
  personName,
  children,
}: {
  role: keyof typeof navByRole;
  roleLabel: string;
  personName: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user: authUser } = useAuth();
  const items = navByRole[role];
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);

  // Close the mobile sidebar and expand the group containing the new page
  // when the route changes (state-adjustment-during-render pattern).
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setSidebarOpen(false);
    setExpandedGroups((prev) => {
      const next = { ...prev };
      items.forEach((item) => {
        if (item.type === "group" && item.items.some((child) => pathname.startsWith(child.href))) {
          next[item.label] = true;
        }
      });
      return next;
    });
  }

  // Close panel on outside click (attribute-based so both the desktop and
  // mobile bell instances can share one panel state)
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (!target.closest("[data-notification-panel]") && !target.closest('[aria-label="Notifications"]')) {
        setPanelOpen(false);
      }
    }
    if (panelOpen) {
      document.addEventListener("mousedown", handleClick);
      return () => document.removeEventListener("mousedown", handleClick);
    }
  }, [panelOpen]);

  // Fetch unread count + notifications — one request returns both. Runs on
  // mount, on a 60s poll, and (separately) when the bell opens; never twice
  // for the same event.
  useEffect(() => {
    if (!authUser?.id) return;
    const userId = authUser.id;
    let active = true;

    async function load() {
      const res = await fetch(
        `/api/notifications?userId=${encodeURIComponent(userId)}&limit=15`
      );
      if (!res.ok || !active) return;
      const json = await res.json();
      if (!active) return;
      setNotifications(json.data ?? []);
      setUnreadCount(json.unread_count ?? 0);
    }

    load();
    const interval = setInterval(load, 60_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [authUser?.id]);

  // Refresh the list when the bell opens (it may be stale since the poll)
  useEffect(() => {
    if (!panelOpen || !authUser?.id) return;
    const userId = authUser.id;
    let active = true;

    async function load() {
      const res = await fetch(
        `/api/notifications?userId=${encodeURIComponent(userId)}&limit=15`
      );
      if (!res.ok || !active) return;
      const json = await res.json();
      if (!active) return;
      setNotifications(json.data ?? []);
      setUnreadCount(json.unread_count ?? 0);
    }

    load();
    return () => {
      active = false;
    };
  }, [panelOpen, authUser?.id]);

  async function markRead(id: string) {
    if (!authUser?.id) return;
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [id], userId: authUser.id }),
    });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    setUnreadCount((prev) => Math.max(0, prev - 1));
  }

  async function markAllRead() {
    if (!authUser?.id) return;
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: authUser.id }),
    });
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
  }

  function handleNotificationClick(n: Notification) {
    if (!n.read) markRead(n.id);
    if (n.link) {
      router.push(n.link);
    }
    setPanelOpen(false);
  }

  function toggleGroup(label: string) {
    setExpandedGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  }

  function isActive(href: string) {
    if (href === `/dashboard/${role}`) return pathname === href;
    return pathname.startsWith(href);
  }

  function renderItem(entry: NavEntry, depth = 0) {
    if (entry.type === "single") {
      return (
        <Link
          key={entry.label}
          href={entry.href}
          className={`focus-ring rounded-sm px-3 py-2 text-[15px] transition-colors ${
            depth > 0 ? "pl-6 text-[14px]" : ""
          } ${
            isActive(entry.href)
              ? "bg-navy-light text-on-navy"
              : "text-on-navy/70 hover:bg-navy-light/60"
          }`}
        >
          {entry.label}
        </Link>
      );
    }

    // Group
    const isExpanded = expandedGroups[entry.label] ?? false;
    const hasActiveChild = entry.items.some((child) => pathname.startsWith(child.href));

    return (
      <div key={entry.label}>
        <button
          onClick={() => toggleGroup(entry.label)}
          className={`focus-ring flex w-full items-center justify-between rounded-sm px-3 py-2 text-[15px] transition-colors ${
            hasActiveChild && !isExpanded
              ? "text-on-navy"
              : "text-on-navy/50 hover:text-on-navy/70"
          }`}
        >
          <span className="font-medium uppercase tracking-wider text-[11px]">{entry.label}</span>
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className={`transition-transform ${isExpanded ? "rotate-90" : ""}`}
          >
            <path d="M4 2l4 4-4 4" />
          </svg>
        </button>
        {isExpanded && (
          <div className="ml-1 mt-0.5 space-y-0.5">
            {entry.items.map((child) => (
              <Link
                key={child.href}
                href={child.href}
                className={`focus-ring block rounded-sm px-3 py-1.5 text-[14px] transition-colors ${
                  isActive(child.href)
                    ? "bg-navy-light text-on-navy"
                    : "text-on-navy/60 hover:bg-navy-light/60"
                }`}
              >
                {child.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    );
  }

  const renderNotifications = (tone: "light" | "dark") => (
    <div className="relative">
      <button
        onClick={() => setPanelOpen((p) => !p)}
        className={`focus-ring relative rounded-sm p-3 ${
          tone === "dark" ? "text-on-navy/60 hover:text-on-navy" : "text-ink/40 hover:text-ink"
        }`}
        aria-label="Notifications"
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M10 2a5 5 0 00-5 5v3l-1.3 2.6a.5.5 0 00.45.7h11.7a.5.5 0 00.45-.7L15 10V7a5 5 0 00-5-5z" />
          <path d="M8 14a2 2 0 004 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-azure text-[10px] font-bold text-on-navy">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {panelOpen && (
        <div
          data-notification-panel=""
          className="glass-strong absolute right-0 top-full z-50 mt-2 w-[min(380px,calc(100vw-2rem))] rounded-card"
        >
          <div className="flex items-center justify-between border-b border-ink/10 px-4 py-3">
            <p className="font-display text-sm italic text-ink">Notifications</p>
            {unreadCount > 0 && (
              <button onClick={markAllRead} className="text-xs text-azure-dark hover:text-azure">
                Mark all as read
              </button>
            )}
          </div>
          <div className="max-h-[400px] overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-6 text-center">
                <EmptyState title="All caught up" description="No notifications yet." compact />
              </div>
            ) : (
              notifications.map((n) => (
                <button
                  key={n.id}
                  onClick={() => handleNotificationClick(n)}
                  className={`w-full border-b border-ink/5 px-4 py-3 text-left transition-colors hover:bg-ink/5 ${
                    n.read ? "opacity-60" : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {!n.read && (
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-azure" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className={`text-[13px] ${n.read ? "text-ink/60" : "font-medium text-ink"}`}>
                        {n.title}
                      </p>
                      <p className="mt-0.5 text-xs text-ink/50 line-clamp-2">{n.message}</p>
                      <p className="mt-1 text-[11px] text-ink/30">{timeAgo(n.created_at)}</p>
                    </div>
                    {n.kind === "alert" && (
                      <span className="mt-0.5 shrink-0 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
                        Alert
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-paper">
      {/* Mobile header */}
      <div className="flex items-center justify-between border-b border-ink/10 bg-navy px-4 py-3 text-on-navy md:hidden">
        <button
          onClick={() => setSidebarOpen(true)}
          className="focus-ring rounded-sm p-2.5"
          aria-label="Open menu"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M3 7h18M3 12h18M3 17h18" />
          </svg>
        </button>
        <Link href="/" className="flex items-center gap-2">
          <Logo size={20} variant="on-dark" />
        </Link>
        <div className="flex items-center gap-1">
          {renderNotifications("dark")}
          <ThemeToggle variant="on-dark" />
        </div>
      </div>

      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-navy/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]">
        {/* Sidebar */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 w-[240px] flex flex-col border-r border-ink/10 bg-navy text-on-navy transition-transform duration-200 md:static md:translate-x-0 ${
            sidebarOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between px-6 py-6">
            <Link href="/" className="flex items-center gap-2 focus-ring w-fit rounded-sm">
              <Logo size={22} variant="on-dark" />
            </Link>
            <button
              onClick={() => setSidebarOpen(false)}
              className="focus-ring rounded-sm p-2.5 text-on-navy/50 hover:text-on-navy md:hidden"
              aria-label="Close menu"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>

          <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-4 pb-6">
            {items.map((entry) => renderItem(entry))}
          </nav>

          <div className="border-t border-on-navy/10 px-6 py-5">
            <p className="font-mono text-[11px] uppercase text-azure-light">{roleLabel}</p>
            <p className="mt-1 truncate text-sm text-on-navy/80">{personName}</p>
            <button
              onClick={async () => {
                const { signOut } = await import("@/lib/auth");
                await signOut();
                router.push("/login");
              }}
              className="focus-ring mt-3 inline-block rounded-sm text-sm text-on-navy/50 hover:text-on-navy/80"
            >
              Log out
            </button>
          </div>
        </aside>

        {/* Main content */}
        <div className="min-h-screen">
          {/* Top header bar */}
          <header className="hidden border-b border-ink/10 bg-paper/70 px-6 py-3 backdrop-blur-md md:block">
            <div className="flex items-center justify-between">
              <div />
              <div className="flex items-center gap-4">
                <ThemeToggle />
                {renderNotifications("light")}

                <div className="text-right">
                  <p className="text-sm font-medium text-ink">{personName}</p>
                  <p className="text-xs text-ink/50 capitalize">{roleLabel}</p>
                </div>
              </div>
            </div>
          </header>

          <div className="px-6 py-10 md:px-12 md:py-14">{children}</div>
        </div>
      </div>
    </div>
  );
}
