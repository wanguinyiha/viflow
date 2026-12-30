import { ArrowRight } from "lucide-react";
import HeroShowcase from "./HeroShowcase";
import { DEMO, REPO, repoFile } from "./links";
import { GitHubMark, LinkButton } from "./ui";

export default function LandingHero() {
  return (
    <section className="mx-auto max-w-6xl px-5 pt-12 pb-16 sm:px-8 sm:pt-14 sm:pb-24">
      <p className="inline-block rounded-full border border-lp-line bg-white px-3 py-1 font-landing-mono text-xs text-lp-soft">
        Ed25519 Offline Verification · Next.js + Postgres
      </p>
      <h1 className="mt-6 max-w-4xl text-[2.5rem] leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-6xl">
        Know who is inside your <span className="whitespace-nowrap">hostel—</span><wbr />even when the Wi-Fi drops.
      </h1>
      <p className="mt-6 max-w-2xl text-lg leading-relaxed text-lp-soft">
        Students invite guests and share passes on WhatsApp. Guards compare faces with IDs in
        seconds, and verify signed visit codes with no connection at all. Admins get a live board
        and searchable audit trail.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <LinkButton href={DEMO}>
          Try the live demo <ArrowRight size={16} aria-hidden="true" />
        </LinkButton>
        <LinkButton href={REPO} look="outline">
          <GitHubMark /> View on GitHub
        </LinkButton>
      </div>
      <p className="mt-4 text-sm text-lp-soft">
        Demo includes{" "}
        <a href={`${repoFile("README.md")}#3-run`} className="focus-ring rounded-sm underline underline-offset-4 hover:text-lp-ink">
          Admin, Guard, Resident &amp; Visitor logins
        </a>
        .
      </p>
      <HeroShowcase />
    </section>
  );
}
