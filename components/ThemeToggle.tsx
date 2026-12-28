"use client";

import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

export default function ThemeToggle({
  className = "",
  variant = "on-light",
}: {
  className?: string;
  variant?: "on-light" | "on-dark";
}) {
  const { resolvedTheme, setTheme } = useTheme();
  // hydration-safe "mounted" signal without setState-in-effect
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  const dark = resolvedTheme === "dark";
  const skin =
    variant === "on-dark"
      ? "border-on-navy/15 text-on-navy/70 hover:border-on-navy/30 hover:bg-on-navy/10 hover:text-on-navy"
      : "border-ink/10 text-ink/70 hover:border-ink/25 hover:bg-ink/5 hover:text-ink";

  return (
    <button
      type="button"
      aria-label={
        !mounted ? "Toggle theme" : dark ? "Switch to light mode" : "Switch to dark mode"
      }
      onClick={() => setTheme(dark ? "light" : "dark")}
      className={`focus-ring inline-flex h-11 w-11 items-center justify-center rounded-card border transition-colors ${skin} ${className}`}
    >
      {mounted && (
        <span key={dark ? "dark" : "light"} className="animate-pop">
          {dark ? (
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4" />
            </svg>
          ) : (
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
            </svg>
          )}
        </span>
      )}
    </button>
  );
}
