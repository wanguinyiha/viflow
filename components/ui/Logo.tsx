export default function Logo({
  size = 24,
  variant = "on-light",
  textClassName = "text-lg",
  className = "",
}: {
  size?: number;
  variant?: "on-light" | "on-dark";
  textClassName?: string;
  className?: string;
}) {
  const rect = variant === "on-dark" ? "#F8FAFC" : "currentColor";
  const check = variant === "on-dark" ? "#60A5FA" : "var(--c-accent)";
  return (
    <>
      <svg width={size} height={size} viewBox="0 0 26 26" fill="none" aria-hidden="true" className={className}>
        <rect x="1" y="1" width="24" height="24" rx="3" stroke={rect} strokeWidth="1.5" />
        <path d="M6 9.5L13 17L20 6" stroke={check} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span
        className={`font-display italic tracking-tight ${variant === "on-light" ? "text-ink" : ""} ${textClassName}`}
      >
        ViFlow
      </span>
    </>
  );
}
