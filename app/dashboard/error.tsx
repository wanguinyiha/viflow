"use client";

import { useEffect } from "react";
import DashboardShell from "@/components/DashboardShell";
import ErrorState from "@/components/ui/ErrorState";
import { useAuth } from "@/lib/context/AuthContext";

const ROLE_LABELS = {
  admin: "Administrator",
  guard: "Guard",
  resident: "Resident",
  visitor: "Visitor",
};

/** Shown inside the dashboard, menu included, when a page cannot load. */
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  const { user } = useAuth();
  useEffect(() => console.error(error), [error]);

  const message = (
    <ErrorState
      title="Could not load this page"
      description="The information could not be read from the server, so nothing is shown. Check your connection and try again."
      onRetry={retry}
    />
  );
  if (!user || user.role === "super_admin") return message;
  return (
    <DashboardShell role={user.role} roleLabel={ROLE_LABELS[user.role]} personName={user.full_name}>
      {message}
    </DashboardShell>
  );
}
