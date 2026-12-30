import { FileCheck2, ScanText, ShieldCheck, Workflow } from "lucide-react";
import type { ReactNode } from "react";
import { SectionTitle } from "./ui";

const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded bg-lp-canvas px-1 py-0.5 font-landing-mono text-[13px] text-lp-ink">{children}</code>
);

const CARDS = [
  {
    icon: ScanText,
    title: "Local ID OCR (No Cloud AI)",
    text: (
      <>
        <Code>tesseract.js</Code> reads the ID on our own server and gives a confidence score. Flags such as{" "}
        <Code>id_mismatch</Code> and <Code>low_confidence</Code> ask a person to look. It never rejects anybody.
      </>
    ),
  },
  {
    icon: Workflow,
    title: "Strict State Machine",
    text: (
      <>
        A visit goes <Code>authorized → checked_in → checked_out</Code>. The server refuses every jump, also when
        two guards act at the same moment.
      </>
    ),
  },
  {
    icon: FileCheck2,
    title: "Versioned DPA Consent",
    text: "Nobody signs up without accepting the privacy policy. The exact version is recorded, and consent can be withdrawn at any time.",
  },
  {
    icon: ShieldCheck,
    title: "Abuse & Tenant Isolation",
    text: (
      <>
        Limits per address and per account, strict security headers, and queries scoped by <Code>hostelId</Code>, so
        one hostel never sees another&apos;s visits.
      </>
    ),
  },
];

export default function SecurityGrid() {
  return (
    <section id="security" className="mx-auto max-w-6xl scroll-mt-16 px-5 py-20 sm:px-8 sm:py-28">
      <SectionTitle title="Privacy and security by design">
        ViFlow holds faces and IDs, so it keeps them briefly, shows them to few, and records who looked.
      </SectionTitle>
      <div className="mt-12 grid gap-4 md:grid-cols-2">
        {CARDS.map(({ icon: Icon, title, text }) => (
          <article key={title} className="rounded-xl border border-lp-line bg-white p-6 transition-colors hover:border-lp-soft/40 sm:p-8">
            <Icon size={22} strokeWidth={1.75} aria-hidden="true" />
            <h3 className="mt-5 text-lg font-semibold tracking-tight">{title}</h3>
            <p className="mt-2 leading-relaxed text-lp-soft">{text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
