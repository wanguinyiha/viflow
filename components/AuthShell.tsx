import Link from "next/link";
import Image from "next/image";
import Logo from "./ui/Logo";
import ThemeToggle from "./ThemeToggle";

export default function AuthShell({
  eyebrow,
  title,
  subtitle,
  children,
  footer,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen md:grid-cols-2">
      <div className="relative flex flex-col justify-center px-6 py-16 sm:px-10 md:px-16 lg:px-24">
        <div className="absolute right-6 top-6">
          <ThemeToggle />
        </div>
        <Link href="/" className="mb-10 flex items-center gap-2 focus-ring w-fit rounded-sm">
          <Logo size={24} textClassName="text-lg italic text-ink" />
        </Link>

        <p className="font-mono text-[13px] text-azure-dark">{eyebrow}</p>
        <h1 className="mt-2 font-display text-3xl italic text-ink sm:text-4xl">{title}</h1>
        <p className="mt-3 text-ink/70">{subtitle}</p>

        <div className="mt-9 max-w-sm">{children}</div>

        <p className="mt-8 text-sm text-ink/60">{footer}</p>
      </div>

      <div className="relative hidden items-center justify-center overflow-hidden bg-navy md:flex">
        <Image
          src="/images/hostel-room.jpg"
          alt=""
          aria-hidden="true"
          fill
          loading="eager"
          sizes="50vw"
          className="object-cover opacity-25"
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="animate-float absolute -left-24 top-10 h-72 w-72 rounded-full bg-azure/25 blur-3xl" />
          <div
            className="animate-float absolute -bottom-16 right-0 h-64 w-64 rounded-full bg-sage/15 blur-3xl"
            style={{ animationDelay: "3s" }}
          />
        </div>
        <div className="animate-badge-in relative -rotate-3 w-[300px] rounded-card bg-navy-light text-on-navy shadow-[0_20px_45px_-15px_rgba(0,0,0,0.5)]">
          <div className="flex justify-center pt-4">
            <div className="hole-punch bg-navy-light shadow-[inset_0_2px_3px_rgba(0,0,0,0.4)]" />
          </div>
          <div className="perf-edge-bottom px-6 pb-7 pt-3" style={{ ["--perf-bg" as string]: "#1E3D66" }}>
            <p className="font-mono text-[11px] uppercase text-azure-light">Resident</p>
            <h2 className="mt-2 font-display text-2xl italic">Tendai Wanjiru</h2>
            <p className="mt-1 text-sm text-on-navy/70">Room 214, Block C</p>
            <div className="mt-6 flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-sage-light" />
              <span className="font-mono text-[11px] uppercase text-on-navy/60">
                2 visits authorized today
              </span>
            </div>
          </div>
          <div className="bg-navy px-6 py-3 text-[11px] font-mono text-on-navy/50">
            One profile. Access earned each visit.
          </div>
        </div>
      </div>
    </div>
  );
}
