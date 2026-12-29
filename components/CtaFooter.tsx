import Link from "next/link";
import Image from "next/image";

export default function CtaFooter() {
  return (
    <>
      <section id="get-started" className="relative overflow-hidden border-t border-ink/10">
        <Image
          src="/images/hostel-exterior.jpg"
          alt=""
          aria-hidden="true"
          fill
          sizes="100vw"
          className="object-cover"
        />
        <div aria-hidden="true" className="absolute inset-0 bg-paper/80 backdrop-blur-[2px]" />
        <div className="relative mx-auto max-w-6xl px-6 py-20 text-center md:px-10 md:py-24">
          <h2 className="font-display text-3xl italic text-ink sm:text-4xl">
            Ready to retire the gate book?
          </h2>
          <p className="mx-auto mt-4 max-w-[46ch] text-ink/75">
            Set up ViFlow for your hostel and give residents, guards and
            visitors a faster, better-recorded way through the gate.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/login"
              className="focus-ring rounded-card bg-azure px-6 py-3.5 font-body text-[15px] font-medium text-on-navy transition-colors hover:bg-azure-strong"
            >
              Log in
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-ink/10 bg-navy text-on-navy/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-12 md:flex-row md:items-start md:justify-between md:px-10">
          <div>
            <span className="font-display text-xl italic text-on-navy">ViFlow</span>
            <p className="mt-3 max-w-[36ch] text-sm">
              Reusable visitor profiles. Per-visit authorization. One QR pass
              at the hostel gate.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-12 gap-y-2 text-sm sm:grid-cols-3">
            <Link href="/#how-it-works" className="focus-ring rounded-sm hover:text-on-navy">How it works</Link>
            <Link href="/#roles" className="focus-ring rounded-sm hover:text-on-navy">Who it&apos;s for</Link>
            <Link href="/#faq" className="focus-ring rounded-sm hover:text-on-navy">Questions</Link>
            <Link href="/dashboard/admin" className="focus-ring rounded-sm hover:text-on-navy">Admin</Link>
            <Link href="/dashboard/resident" className="focus-ring rounded-sm hover:text-on-navy">Resident</Link>
            <Link href="/dashboard/guard" className="focus-ring rounded-sm hover:text-on-navy">Guard</Link>
          </div>
        </div>
        <div className="border-t border-on-navy/10 px-6 py-5 text-xs text-on-navy/75 md:px-10">
          &copy; {new Date().getFullYear()} ViFlow.
        </div>
      </footer>
    </>
  );
}
