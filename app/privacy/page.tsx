import Header from "@/components/Header";
import CtaFooter from "@/components/CtaFooter";
import {
  DEFAULT_ID_PHOTO_DAYS,
  DELIVERY_RECORD_DAYS,
  MAX_ID_PHOTO_DAYS,
  POLICY_VERSION,
  policyVersionLabel,
} from "@/lib/policy";

export default function Privacy() {
  return (
    <>
      <Header />
      <main>
        <section className="border-b border-ink/10">
          <div className="mx-auto max-w-3xl px-6 py-20 md:px-10 md:py-28">
            <p className="font-mono text-[13px] text-azure-dark">Legal</p>
            <h1 className="mt-4 font-display text-4xl italic text-ink">Privacy Policy</h1>
            <p className="mt-4 text-sm text-ink/65">
              Last updated: {policyVersionLabel()} (version {POLICY_VERSION})
            </p>
          </div>
        </section>

        <section className="border-b border-ink/10 bg-paper-dim">
          <div className="mx-auto max-w-3xl px-6 py-16 md:px-10 md:py-20">
            <div className="space-y-8 text-ink/70">
              <div>
                <h2 className="font-display text-xl text-ink">Information we collect</h2>
                <p className="mt-3">
                  ViFlow collects information necessary for visitor management: visitor names, email addresses,
                  phone numbers, identity document details, profile photographs, and vehicle registration information.
                  We also collect resident account information including name, email, and room assignment.
                </p>
              </div>
              <div>
                <h2 className="font-display text-xl text-ink">How information is used</h2>
                <p className="mt-3">
                  Visitor information is used solely for the purpose of managing hostel access: verifying identity
                  at the gate, recording visits, and maintaining security logs. Resident information is used for
                  account management and invitation delivery.
                </p>
                <p className="mt-3">
                  A hostel may keep a list of people it does not admit, with the reason. Visitor details are
                  compared with the list of the hostel being visited. Only that hostel&apos;s administrators can
                  read the list; a guard sees that a visitor matches it, but not why.
                </p>
              </div>
              <div>
                <h2 className="font-display text-xl text-ink">Who can see visitor information</h2>
                <p className="mt-3">
                  Visitor profiles are visible to administrators for verification purposes. Guards can view visitor
                  information at the point of check-in. That includes the photo of your face and of your identity
                  document, which they compare with you, but only while you may enter their hostel or are inside.
                  Residents see visit details but not your photos.
                </p>
              </div>
              <div>
                <h2 className="font-display text-xl text-ink">Data retention</h2>
                <p className="mt-3">
                  Visit records and audit logs are maintained for security and accountability purposes. Visitor
                  profile information is retained as long as the visitor&apos;s account is active. Photos of your
                  face and your identity document are deleted
                  automatically after the visitor&apos;s last visit: {DEFAULT_ID_PHOTO_DAYS} days later, unless the
                  hostel has chosen another period of at most {MAX_ID_PHOTO_DAYS} days. When a courier is let in, the
                  guard writes down their name and, if given, their company, phone number and number plate. These
                  details are deleted {DELIVERY_RECORD_DAYS} days after they leave.
                </p>
              </div>
              <div>
                <h2 className="font-display text-xl text-ink">Data security</h2>
                <p className="mt-3">
                  Connections to ViFlow are encrypted. Passwords are stored only in a scrambled form that cannot
                  be turned back. What each person can see depends on their role and their hostel, and every time someone
                  else opens a photo of you or your identity document, it is recorded.
                </p>
              </div>
              <div>
                <h2 className="font-display text-xl text-ink">Your consent</h2>
                <p className="mt-3">
                  When you create an account we record your acceptance of this
                  policy — including the policy version, date, and time — as part
                  of our data processing agreement with you. You can withdraw
                  consent at any time from your profile; withdrawal stops optional
                  processing while visit and audit records are retained for
                  security as described above.
                </p>
              </div>
              <div>
                <p className="text-sm text-ink/65">
                  This is a placeholder privacy policy. It should be reviewed and replaced with legally approved
                  content before production deployment.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>
      <CtaFooter />
    </>
  );
}
