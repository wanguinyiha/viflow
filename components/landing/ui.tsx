import type { ReactNode } from "react";

/** A gate with a tick in it: two posts, and what is checked between them. */
export function GateMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 21V9.5a8 8 0 0 1 16 0V21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="m8.5 13.5 2.5 2.5 4.5-5" stroke="var(--color-online)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GitHubMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

const BUTTON = {
  solid: "bg-lp-ink text-white hover:bg-black",
  outline: "border border-lp-line bg-white text-lp-ink hover:border-lp-soft/50",
  ghost: "text-lp-ink hover:bg-black/5",
};

export function LinkButton({
  href,
  look = "solid",
  size = "md",
  className = "",
  children,
}: {
  href: string;
  look?: keyof typeof BUTTON;
  size?: "sm" | "md";
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className={`press focus-ring inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors ${
        size === "sm" ? "h-9 px-3.5 text-sm" : "h-11 px-5 text-[15px]"
      } ${BUTTON[look]} ${className}`}
    >
      {children}
    </a>
  );
}

export function SectionTitle({ title, children, dark = false }: { title: string; children: ReactNode; dark?: boolean }) {
  return (
    <div className="max-w-2xl">
      <h2 className={`text-3xl font-semibold tracking-[-0.03em] text-balance sm:text-4xl ${dark ? "text-white" : ""}`}>
        {title}
      </h2>
      <p className={`mt-4 text-[17px] leading-relaxed ${dark ? "text-gray-400" : "text-lp-soft"}`}>{children}</p>
    </div>
  );
}
