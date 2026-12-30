import Link from "next/link";
import { DEMO, repoFile } from "./links";
import { GateMark, LinkButton } from "./ui";

const DOCS = [
  ["Architecture", "docs/architecture.md"],
  ["Decisions", "docs/decisions.md"],
  ["Threat Model", "docs/threat-model.md"],
  ["Runbook", "docs/runbook.md"],
  ["Load Test Results", "tests/load/README.md"],
  ["Testing Strategy", "docs/testing-strategy.md"],
];

export function FinalCta() {
  return (
    <section className="border-t border-lp-line bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-16 sm:px-8 sm:py-20 lg:flex-row lg:items-center lg:justify-between">
        <h2 className="max-w-xl text-3xl font-semibold tracking-[-0.03em] text-balance sm:text-4xl">
          Built for real hostel gates. Ready to self-host or explore.
        </h2>
        <div className="flex flex-wrap gap-3">
          <LinkButton href={DEMO}>Try Live Demo</LinkButton>
          <LinkButton href={`${repoFile("README.md")}#docker`} look="outline">Deploy with Docker</LinkButton>
        </div>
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
          <p className="mt-4 flex gap-5">
            <Link href="/privacy" className={link}>Privacy</Link>
            <Link href="/terms" className={link}>Terms</Link>
            <Link href="/help" className={link}>Help</Link>
          </p>
        </div>
        <nav aria-label="Project documents">
          <ul className="grid grid-cols-2 gap-x-10 gap-y-3 sm:grid-cols-3">
            {DOCS.map(([label, path]) => (
              <li key={path}><a href={repoFile(path)} className={link}>{label}</a></li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
