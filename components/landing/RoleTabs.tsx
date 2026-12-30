"use client";

import { useRef, useState } from "react";
import { Check } from "lucide-react";
import { BrowserFrame, PhoneFrame } from "./Frames";
import { SectionTitle } from "./ui";

type Shot = { shot: string; alt: string };

const ROLES: { name: string; title: string; points: string[]; desktop?: Shot; phones: Shot[] }[] = [
  {
    name: "Resident",
    title: "Invite a guest in one short form.",
    points: [
      "Pick a favourite or type an email address, choose the day, and send.",
      "Share the visit code and link through WhatsApp.",
      "See whether each guest is expected, inside or gone.",
    ],
    desktop: { shot: "resident-invite", alt: "Invitation form with a preview of the message the visitor gets" },
    phones: [{ shot: "resident-share-phone", alt: "Resident's phone: the visit code and a button to open WhatsApp" }],
  },
  {
    name: "Visitor",
    title: "Register once, then show a code.",
    points: [
      "The phone checks for blur and bad light before a photo is uploaded.",
      "The pass has a QR code, and a short visit code to read out.",
      "Saved details are ready for the next invitation.",
    ],
    phones: [
      { shot: "visitor-photos-phone", alt: "Photo guide on a phone, with a photo that passed the check" },
      { shot: "visitor-pass-phone", alt: "Visitor pass on a phone with QR code, visit code, room and times" },
    ],
  },
  {
    name: "Guard",
    title: "Compare the face with the ID, then decide.",
    points: [
      "Selfie and ID photo side by side, with the room and resident below.",
      "A watchlisted ID number or email is blocked. A similar name only warns.",
      "Couriers get a 15–60 minute pass. Offline actions sync when the signal returns.",
    ],
    desktop: { shot: "guard-verify", alt: "Guard page with a visit code, and the visitor's face next to their ID photo" },
    phones: [{ shot: "guard-verify-phone", alt: "The same photo check on a phone" }],
  },
  {
    name: "Admin",
    title: "See who is inside right now.",
    points: [
      "A live board of the visitors and couriers in the building.",
      "Search the audit log by person, action or date.",
      "Import rooms from a CSV file. Each hostel sees only its own data.",
    ],
    desktop: { shot: "admin-dashboard", alt: "Admin dashboard: who is inside now, with today's figures below" },
    phones: [],
  },
];

const AUDIT = { shot: "admin-audit", alt: "Audit log with search and filters by action and date" };

export default function RoleTabs() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  // Arrow keys move between tabs, as people who use a keyboard expect.
  function onKeyDown(event: React.KeyboardEvent) {
    const last = ROLES.length - 1;
    const next = {
      ArrowRight: active === last ? 0 : active + 1,
      ArrowLeft: active === 0 ? last : active - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <section id="roles" className="mx-auto max-w-6xl scroll-mt-16 px-5 py-20 sm:px-8 sm:py-28">
      <SectionTitle title="Four people, one visit.">
        Everybody who is part of a visit gets their own screen, and sees only what they need.
      </SectionTitle>

      <div role="tablist" aria-label="Roles" onKeyDown={onKeyDown} className="mt-10 flex border-b border-lp-line">
        {ROLES.map(({ name }, i) => (
          <button
            key={name}
            ref={(el) => { tabs.current[i] = el; }}
            type="button"
            role="tab"
            id={`tab-${name}`}
            aria-selected={i === active}
            aria-controls={`panel-${name}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={`focus-ring -mb-px flex-1 border-b-2 px-2 py-3 text-[15px] font-medium sm:flex-none sm:px-6 ${
              i === active ? "border-lp-ink text-lp-ink" : "border-transparent text-lp-soft hover:text-lp-ink"
            }`}
          >
            {name}
          </button>
        ))}
      </div>

      {ROLES.map(({ name, title, points, desktop, phones }, i) => (
        <div
          key={name}
          role="tabpanel"
          id={`panel-${name}`}
          aria-labelledby={`tab-${name}`}
          hidden={i !== active}
          className={i === active ? "grid animate-fade-in items-center gap-10 pt-10 lg:min-h-[35rem] lg:grid-cols-[21rem_1fr] lg:gap-14" : ""}
        >
          <div>
            <h3 className="text-2xl font-semibold tracking-[-0.02em] text-balance">{title}</h3>
            <ul className="mt-6 space-y-4">
              {points.map((point) => (
                <li key={point} className="flex gap-3 leading-relaxed text-lp-soft">
                  <Check size={18} aria-hidden="true" className="mt-1 shrink-0 text-online" />
                  {point}
                </li>
              ))}
            </ul>
          </div>

          {desktop ? (
            <div className="relative">
              <div className={phones.length > 0 ? "sm:pr-24 sm:pb-16" : "pb-16 sm:pr-16 sm:pb-40"}>
                <BrowserFrame {...desktop} address={`viflow / ${name.toLowerCase()}`} />
              </div>
              {phones.length > 0 ? (
                <div className="mx-auto mt-6 w-52 sm:absolute sm:right-0 sm:bottom-0 sm:mt-0 sm:w-44">
                  <PhoneFrame shots={phones} />
                </div>
              ) : (
                <div className="-mt-10 sm:absolute sm:right-0 sm:bottom-0 sm:mt-0 sm:w-[72%]">
                  <BrowserFrame {...AUDIT} address="viflow / admin / audit" />
                </div>
              )}
            </div>
          ) : (
            <div className="flex justify-center gap-4 sm:gap-8">
              {phones.map((phone) => (
                <div key={phone.shot} className="w-1/2 max-w-64">
                  <PhoneFrame shots={[phone]} />
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
