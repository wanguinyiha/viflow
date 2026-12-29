import Link from "next/link";
import Logo from "@/components/ui/Logo";

export default function GuestPage() {
  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b border-ink/10 bg-paper-dim/50">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2 focus-ring rounded-sm">
            <Logo size={24} textClassName="text-lg italic text-ink" />
          </Link>

          <div className="flex items-center gap-3">
            <Link href="/login" className="focus-ring rounded-sm px-4 py-2 text-sm font-medium text-ink hover:bg-ink/5">
              Log in
            </Link>
            <Link href="/register" className="focus-ring rounded-card bg-azure px-4 py-2 text-sm font-medium text-on-navy hover:bg-azure-strong">
              Register
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-12 md:py-16">
        <h1 className="font-display text-4xl italic text-ink">How to Visit</h1>
        <p className="mt-3 text-lg text-ink/65">
          ViFlow makes it easy for residents to invite visitors and for guards to verify entries.
          Here&apos;s how the process works.
        </p>

        <div className="mt-12 space-y-10">
          {/* Step 1 */}
          <div className="flex gap-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-azure/10 font-display text-lg text-azure-dark">
              1
            </div>
            <div>
              <h2 className="font-display text-xl text-ink">Get an Invitation</h2>
              <p className="mt-2 text-ink/65">
                A resident who lives in the hostel will send you an invitation link.
                It comes by email or in a message such as WhatsApp, with your visit code.
              </p>
            </div>
          </div>

          {/* Step 2 */}
          <div className="flex gap-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-azure/10 font-display text-lg text-azure-dark">
              2
            </div>
            <div>
              <h2 className="font-display text-xl text-ink">Register Your Details</h2>
              <p className="mt-2 text-ink/65">
                Open the link you were sent and fill in your details: name, phone, ID number and, if you like, photos of your face and ID.
                If you&apos;re coming by vehicle, you can add your registration number too.
              </p>
            </div>
          </div>

          {/* Step 3 */}
          <div className="flex gap-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-azure/10 font-display text-lg text-azure-dark">
              3
            </div>
            <div>
              <h2 className="font-display text-xl text-ink">Show Your Visit Code</h2>
              <p className="mt-2 text-ink/65">
                When you arrive at the hostel gate, show your visit code (e.g., <span className="font-mono text-ink">VF-A2B3C</span>)
                to the guard. The guard will verify your identity against the invitation details.
              </p>
            </div>
          </div>

          {/* Step 4 */}
          <div className="flex gap-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-azure/10 font-display text-lg text-azure-dark">
              4
            </div>
            <div>
              <h2 className="font-display text-xl text-ink">Check In &amp; Visit</h2>
              <p className="mt-2 text-ink/65">
                Once verified, the guard will check you in. Enjoy your visit!
                When you leave, the guard will check you out automatically.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-14 rounded-card border border-ink/15 bg-paper-dim p-6">
          <h2 className="font-display text-lg text-ink">Don&apos;t have an invitation?</h2>
          <p className="mt-2 text-sm text-ink/65">
            You need to be invited by a resident before you can visit.
            If you know a resident, ask them to send you an invitation through ViFlow.
          </p>
          <div className="mt-4 flex gap-3">
            <Link href="/login" className="focus-ring rounded-card bg-azure px-5 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-strong">
              Log In
            </Link>
            <Link href="/" className="focus-ring rounded-card border border-ink/20 px-5 py-2.5 text-sm text-ink hover:border-ink/40">
              Back to Home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
