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
    { type: "single", label: "Deliveries", href: "/dashboard/guard/deliveries" },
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
        { label: "Roll Call", href: "/dashboard/admin/roll-call" },
        { label: "Watchlist", href: "/dashboard/admin/watchlist" },
        { label: "Deliveries", href: "/dashboard/admin/deliveries" },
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

/* ── Mobile bottom tab bar ──────────────────────────────────────────────── */
const tabPaths: Record<string, string[]> = {
  "/dashboard/resident": ["M3 10.5 12 3l9 7.5", "M5 9.5V21h14V9.5"],
  "/dashboard/resident/invitations/new": ["M12 5v14", "M5 12h14"],
  "/dashboard/resident/visitors": [
    "M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",
    "M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    "M22 20v-2a4 4 0 0 0-3-3.87",
  ],
  "/dashboard/resident/favourites": [
    "m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1L3.2 9.4l6.1-.9z",
  ],
  "/dashboard/resident/invitations": [
    "M4 6h16v12H4z",
    "m4 7 8 6 8-6",
  ],
  "/dashboard/resident/active": [
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18",
    "M12 7v5l3 3",
  ],
  "/dashboard/resident/history": [
    "M3 12a9 9 0 1 0 3-6.7",
    "M3 4v5h5",
    "M12 8v4l3 2",
  ],
  "/dashboard/resident/profile": [
    "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    "M4 21a8 8 0 0 1 16 0",
  ],
  "/dashboard/resident/settings": [
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
    "M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1",
  ],
  "/dashboard/guard": ["M3 10.5 12 3l9 7.5", "M5 9.5V21h14V9.5"],
  "/dashboard/guard/verify": [
    "M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6z",
    "m9 12 2 2 4-4",
  ],
  "/dashboard/guard/deliveries": ["M4 8l8-4 8 4v8l-8 4-8-4z", "m4 8 8 4 8-4", "M12 12v8"],
  "/dashboard/guard/active": [
    "M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",
    "M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    "M22 20v-2a4 4 0 0 0-3-3.87",
  ],
  "/dashboard/guard/log": ["M8 6h13", "M8 12h13", "M8 18h13", "M3.5 6h.01", "M3.5 12h.01", "M3.5 18h.01"],
  "/dashboard/guard/activity": [
    "M3 12h4l3-8 4 16 3-8h4",
  ],
  "/dashboard/guard/profile": [
    "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    "M4 21a8 8 0 0 1 16 0",
  ],
  "/dashboard/guard/settings": [
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
    "M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1",
  ],
  "/dashboard/admin": ["M3 10.5 12 3l9 7.5", "M5 9.5V21h14V9.5"],
  "/dashboard/admin/rooms": [
    "M4 21V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v16",
    "M3 21h18",
    "M13.5 12.5h.01",
  ],
  "/dashboard/admin/reports": ["M4 20V10", "M10 20V4", "M16 20v-7", "M22 20H2"],
  "/dashboard/admin/settings": [
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
    "M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1",
  ],
};

const tabLabels: Record<string, string> = {
  "/dashboard/resident/invitations/new": "Invite",
  "/dashboard/resident/visitors": "Visitors",
  "/dashboard/resident/favourites": "Favourites",
  "/dashboard/resident/invitations": "Invites",
  "/dashboard/resident/active": "Active",
  "/dashboard/resident/history": "History",
  "/dashboard/guard/verify": "Verify",
  "/dashboard/guard/deliveries": "Deliveries",
  "/dashboard/guard/active": "Active",
  "/dashboard/guard/log": "Log",
  "/dashboard/guard/activity": "Activity",
};

function TabIcon({ href }: { href: string }) {
  const paths = tabPaths[href] ?? ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18"];
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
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
  const flatItems = items.filter((i): i is NavSingle => i.type === "single");
  const tabs = flatItems.slice(0, 4);
  const showTabs = flatItems.length >= 3;
  const hasMoreTabs =
    flatItems.length > tabs.length || items.some((i) => i.type === "group");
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

  // The most exact match, so that "Create Invitation" does not also mark "Invitations".
  const activeHref = items
    .flatMap((item) => (item.type === "group" ? item.items : [item]))
    .map((item) => item.href)
    .filter(
      (href) =>
        pathname === href || (href !== `/dashboard/${role}` && pathname.startsWith(`${href}/`))
    )
    .sort((a, b) => b.length - a.length)[0];
  const isActive = (href: string) => href === activeHref;

  // Label of the page currently open, for the desktop top bar
  let currentLabel = "";
  for (const entry of items) {
    if (entry.type === "single" && isActive(entry.href)) {
      currentLabel = entry.label;
      break;
    }
    if (entry.type === "group") {
      const child = entry.items.find((c) => pathname.startsWith(c.href));
      if (child) {
        currentLabel = child.label;
        break;
      }
    }
  }

  function renderItem(entry: NavEntry, depth = 0) {
    if (entry.type === "single") {
      return (
        <Link
          key={entry.label}
          href={entry.href}
          className={`focus-ring relative rounded-sm px-3 py-2 text-[15px] transition-colors ${
            depth > 0 ? "pl-6 text-[14px]" : ""
          } ${
            isActive(entry.href)
              ? "bg-navy-light font-medium text-on-navy before:absolute before:left-0 before:top-1/2 before:h-4 before:w-0.5 before:-translate-y-1/2 before:rounded-full before:bg-azure-light"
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
              : "text-on-navy/75 hover:text-on-navy/70"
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
                    ? "bg-navy-light font-medium text-on-navy"
                    : "text-on-navy/75 hover:bg-navy-light/60"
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
          tone === "dark" ? "text-on-navy/75 hover:text-on-navy" : "text-ink/65 hover:text-ink"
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
              <button onClick={markAllRead} className="text-xs text-azure-dark hover:underline">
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
                      <p className={`text-[13px] ${n.read ? "text-ink/65" : "font-medium text-ink"}`}>
                        {n.title}
                      </p>
                      <p className="mt-0.5 text-xs text-ink/65 line-clamp-2">{n.message}</p>
                      <p className="mt-1 text-[11px] text-ink/65">{timeAgo(n.created_at)}</p>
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
              className="focus-ring rounded-sm p-2.5 text-on-navy/75 hover:text-on-navy md:hidden"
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
              className="focus-ring mt-3 inline-block rounded-sm text-sm text-on-navy/75 hover:text-on-navy/80"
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
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[11px] uppercase tracking-widest text-ink/65">
                  {roleLabel}
                </span>
                {currentLabel && (
                  <>
                    <span className="text-ink/65">/</span>
                    <span className="font-display text-sm italic text-ink/75">
                      {currentLabel}
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-4">
                <ThemeToggle />
                {renderNotifications("light")}

                <div className="text-right">
                  <p className="text-sm font-medium text-ink">{personName}</p>
                  <p className="text-xs text-ink/65 capitalize">{roleLabel}</p>
                </div>
              </div>
            </div>
          </header>

          <div className="px-6 py-10 pb-28 md:px-12 md:py-14 md:pb-14">{children}</div>
        </div>
      </div>

      {/* Mobile bottom tab bar */}
      {showTabs && (
        <nav
          className="fixed inset-x-0 bottom-0 z-40 border-t border-ink/10 bg-paper/95 backdrop-blur-md md:hidden"
          aria-label="Quick navigation"
        >
          <div className="flex items-stretch">
            {tabs.map((tab) => {
              const active = isActive(tab.href);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={`focus-ring flex min-w-0 flex-1 flex-col items-center gap-1 px-1 pb-[calc(env(safe-area-inset-bottom)_+_0.35rem)] pt-2 text-[10px] font-medium transition-colors ${
                    active ? "text-azure-dark" : "text-ink/65 hover:text-ink/75"
                  }`}
                >
                  <TabIcon href={tab.href} />
                  <span className="w-full truncate text-center">
                    {tabLabels[tab.href] ?? tab.label}
                  </span>
                </Link>
              );
            })}
            {hasMoreTabs && (
              <button
                onClick={() => setSidebarOpen(true)}
                className="focus-ring flex min-w-0 flex-1 flex-col items-center gap-1 px-1 pb-[calc(env(safe-area-inset-bottom)_+_0.35rem)] pt-2 text-[10px] font-medium text-ink/65 transition-colors hover:text-ink/75"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
                  <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
                  <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
                </svg>
                <span>More</span>
              </button>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
