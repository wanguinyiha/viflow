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

export function DemoButton({
  size = "md",
  children,
}: {
  size?: "sm" | "md";
  children: ReactNode;
}) {
  return (
    <a
      href="/login"
      className={`press focus-ring inline-flex items-center justify-center gap-2 rounded-lg bg-lp-ink font-medium text-white transition-colors hover:bg-black ${
        size === "sm" ? "h-9 px-3.5 text-sm" : "h-11 px-5 text-[15px]"
      }`}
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
