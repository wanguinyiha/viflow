"use client";

import { useState } from "react";
import { BrowserFrame, PhoneFrame } from "./Frames";

const PHONES = [
  { shot: "guard-verify-phone", alt: "Guard's phone online: the visitor's face next to their ID photo" },
  { shot: "guard-offline-phone", alt: "Guard's phone offline: the same visit found in the signed list saved on the phone" },
];

/** The guard's two screens. The switch shows what is left when the signal goes. */
export default function HeroShowcase() {
  const [online, setOnline] = useState(true);

  const option = (value: boolean, label: string, on: string) => (
    <button
      type="button"
      aria-pressed={online === value}
      onClick={() => setOnline(value)}
      className={`focus-ring flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 whitespace-nowrap ${
        online === value ? on : "text-lp-soft hover:text-lp-ink"
      }`}
    >
      <span aria-hidden="true" className={`size-2 rounded-full border border-current ${online === value ? "bg-current" : ""}`} />
      {label}
    </button>
  );

  return (
    <div className="relative mt-12">
      <div className="lg:w-[86%]">
        <BrowserFrame
          eager
          shot="guard-verify"
          address="viflow / guard / verify"
          alt="Guard page on a computer: visit code, the visitor's face and ID photo side by side, room and resident, and buttons to check in or deny"
        />
      </div>

      <div className="mx-auto mt-6 w-68 lg:absolute lg:top-5 lg:right-0 lg:mt-0">
        <div
          role="group"
          aria-label="Connection of the guard's phone"
          className="flex gap-1 rounded-lg border border-lp-line bg-white p-1 font-landing-mono text-xs shadow-sm"
        >
          {option(true, "Online", "bg-emerald-50 text-online-text")}
          {option(false, "Simulate Offline", "bg-amber-50 text-offline-text")}
        </div>
        <p
          role="status"
          className={`my-2.5 rounded-lg border px-3 py-2 font-landing-mono text-xs leading-relaxed transition-colors ${
            online ? "border-online/30 bg-emerald-50 text-online-text" : "border-offline/40 bg-amber-50 text-offline-text"
          }`}
        >
          {online ? "Connected · Face and ID loaded from the server" : "0 bars · Signature verified locally via Ed25519"}
        </p>
        <PhoneFrame eager shots={PHONES} active={online ? 0 : 1} />
      </div>
    </div>
  );
}
