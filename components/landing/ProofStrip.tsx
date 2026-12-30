import { repoFile } from "./links";

const FACTS = [
  { figure: "< 3 sec", text: "Photo check on simulated slow 4G", href: `${repoFile("tests/load/README.md")}#one-guard-with-a-phone` },
  { figure: "0 bars", text: "Ed25519-signed offline snapshot verification" },
  { figure: "1 / room", text: "DB-enforced room exclusivity under concurrent edits" },
  { figure: "90 days", text: "Configurable photo auto-wipe & DPA consent" },
];

export default function ProofStrip() {
  return (
    <section aria-label="ViFlow in figures" className="border-y border-lp-line bg-white">
      <dl className="mx-auto grid max-w-6xl gap-px bg-lp-line sm:grid-cols-2 lg:grid-cols-4">
        {FACTS.map(({ figure, text, href }) => (
          <div key={figure} className="flex flex-col-reverse justify-end bg-white px-5 py-7 sm:px-8">
            <dt className="mt-2 text-sm leading-relaxed text-lp-soft">
              {href ? (
                <a href={href} className="focus-ring rounded-sm underline underline-offset-4 hover:text-lp-ink">{text}</a>
              ) : (
                text
              )}
            </dt>
            <dd className="font-landing-mono text-2xl font-medium tracking-tight">{figure}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
