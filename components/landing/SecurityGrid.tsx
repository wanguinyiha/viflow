import { FileCheck2, ScanText, ShieldCheck, Workflow } from "lucide-react";
import { SectionTitle } from "./ui";

const CARDS = [
  {
    icon: ScanText,
    title: "IDs are read on our own server",
    text: "No cloud AI sees them. A photo that is hard to read is marked for a person to check, and nobody is rejected automatically.",
  },
  {
    icon: Workflow,
    title: "No step can be skipped",
    text: "Nobody is checked in without an approved visit, or checked out before they came in, even when two guards act at once.",
  },
  {
    icon: FileCheck2,
    title: "Consent, and an end date",
    text: "Visitors accept the privacy policy and can withdraw. Their photos are deleted 90 days after the last visit, unless the hostel sets another period.",
  },
  {
    icon: ShieldCheck,
    title: "Each hostel sees only its own visits",
    text: "Guards see photos only while a visitor may enter, every view is recorded, and login attempts are limited.",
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
