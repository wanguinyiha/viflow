function InboxIcon() {
  return (
    <svg
      width="48"
      height="48"
      viewBox="0 0 56 56"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="8" y="12" width="40" height="32" rx="5" />
      <path d="M8 31h11l3.5 5.5h11L37 31h11" />
      <path d="M19 21h18M19 26h11" opacity="0.55" />
      <circle cx="45" cy="17" r="1.4" fill="currentColor" stroke="none" opacity="0.5" />
    </svg>
  );
}

export default function EmptyState({
  title = "Nothing here yet",
  description,
  action,
  icon,
  compact = false,
}: {
  title?: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-card border border-dashed border-ink/15 text-center ${
        compact ? "gap-1 px-4 py-6" : "px-6 py-16"
      }`}
    >
      <div className={compact ? "text-ink/20" : "mb-4 text-ink/20"}>{icon ?? <InboxIcon />}</div>
      <h3
        className={
          compact ? "font-body text-sm font-medium text-ink/60" : "font-display text-xl text-ink"
        }
      >
        {title}
      </h3>
      <p
        className={
          compact ? "text-xs text-ink/50" : "mt-2 max-w-sm text-sm text-ink/50"
        }
      >
        {description}
      </p>
      {action && !compact && <div className="mt-6">{action}</div>}
    </div>
  );
}
