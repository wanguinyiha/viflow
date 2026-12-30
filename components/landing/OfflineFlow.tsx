import { repoFile } from "./links";
import { SectionTitle } from "./ui";

const STEPS = [
  { name: "SYNC", text: "While online, the guard's device downloads a snapshot of valid visits, signed with Ed25519." },
  { name: "VERIFY", text: "With no connection, the browser checks the signature itself and looks the visit code up." },
  { name: "RECONCILE", text: "Check-ins and check-outs wait on the device, and are sent when the signal returns." },
];

export default function OfflineFlow() {
  return (
    <section id="offline" className="scroll-mt-16 bg-lp-night text-white">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
        <SectionTitle dark title="How offline verification works">
          The server signs with a private key that never leaves it. The guard&apos;s phone can check
          the list, but cannot make one up.
        </SectionTitle>

        <ol className="mt-14 grid gap-10 md:grid-cols-3 md:gap-0">
          {STEPS.map(({ name, text }, i) => (
            <li key={name} className="md:pr-10">
              <div aria-hidden="true" className="mb-5 flex items-center">
                <span className={`size-3 rounded-full border-2 ${i === 1 ? "border-amber-500" : "border-emerald-500"}`} />
                {i < STEPS.length - 1 && <span className="ml-3 h-px flex-1 bg-lp-night-line max-md:hidden md:-mr-7" />}
              </div>
              <h3 className="font-landing-mono text-sm font-medium">
                <span className="text-gray-400">{i + 1}.</span> {name}
              </h3>
              <p className="mt-3 leading-relaxed text-gray-400">{text}</p>
            </li>
          ))}
        </ol>

        <div className="mt-14 grid items-center gap-8 rounded-xl border border-lp-night-line p-6 sm:p-8 lg:grid-cols-[1.4fr_1fr]">
          <pre
            tabIndex={0}
            role="region"
            aria-label="Example of a check"
            className="focus-ring overflow-x-auto rounded font-landing-mono text-[13px] leading-7 text-gray-300"
          >
            <code>
              <span className="text-gray-400">{"// in the guard's browser, 0 bars\n"}</span>
              {'await lookupSnapshot(publicKey, snapshot, "VF-7D3PR")\n\n'}
              {"{ "}
              <span className="text-emerald-400">ok: true</span>
              {',\n  entry: { code: "VF-7D3PR", name: "Wanja Nduta",\n           block: "A", room: "A-04", '}
              <span className="text-amber-400">{'status: "authorized"'}</span>
              {" } }"}
            </code>
          </pre>
          <p className="text-sm leading-relaxed text-gray-400">
            Change one letter of the saved list and the answer is{" "}
            <code className="font-landing-mono text-rose-400">invalid_signature</code>. A list older than 24
            hours lets nobody in. Photos need a connection, so offline the guard asks for the ID card.{" "}
            <a href={repoFile("docs/threat-model.md")} className="focus-ring rounded-sm text-white underline underline-offset-4">
              Known limits
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}
