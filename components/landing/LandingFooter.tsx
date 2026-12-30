import Link from "next/link";
import { DemoButton, GateMark } from "./ui";

export function FinalCta() {
  return (
    <section className="border-t border-lp-line bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 items-start py-16 sm:px-8 sm:py-20 lg:flex-row lg:items-center lg:justify-between">
        <h2 className="max-w-xl text-3xl font-semibold tracking-[-0.03em] text-balance sm:text-4xl">
          Built for real hostel gates. See it for yourself.
        </h2>
        <DemoButton>Try Live Demo</DemoButton>
      </div>
    </section>
  );
}

export default function LandingFooter() {
  const link = "focus-ring rounded-sm text-sm text-lp-soft transition-colors hover:text-lp-ink";
  return (
    <footer className="border-t border-lp-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-12 sm:px-8 md:flex-row md:justify-between">
        <div>
          <p className="flex items-center gap-2 font-semibold tracking-tight"><GateMark size={20} /> ViFlow</p>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-lp-soft">
            Visitor management for rented university hostels, where each student has their own room.
          </p>
        </div>
        <nav aria-label="More" className="flex gap-6">
          <Link href="/privacy" className={link}>Privacy</Link>
          <Link href="/terms" className={link}>Terms</Link>
          <Link href="/help" className={link}>Help</Link>
        </nav>
      </div>
    </footer>
  );
}
