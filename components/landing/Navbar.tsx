"use client";

import { useState } from "react";
import { Menu, X } from "lucide-react";
import { DEMO, REPO } from "./links";
import { GateMark, GitHubMark, LinkButton } from "./ui";

const LINKS = [
  { href: "#roles", label: "Features" },
  { href: "#offline", label: "How Offline Works" },
  { href: "#security", label: "Security" },
  { href: `${REPO}/tree/main/docs`, label: "Docs" },
];

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const links = LINKS.map(({ href, label }) => (
    <a
      key={href}
      href={href}
      onClick={() => setOpen(false)}
      className="focus-ring rounded-md px-3 py-2.5 text-sm text-lp-soft transition-colors hover:text-lp-ink md:py-2"
    >
      {label}
    </a>
  ));

  return (
    <header className="sticky top-0 z-50 border-b border-lp-line bg-lp-canvas/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
        <a href="#top" className="focus-ring flex items-center gap-2 rounded-md text-lg font-semibold tracking-tight">
          <GateMark />
          ViFlow
        </a>
        <nav aria-label="Main" className="hidden items-center md:flex">{links}</nav>
        <div className="flex items-center gap-1.5">
          <LinkButton href={REPO} look="ghost" size="sm" className="max-lg:hidden">
            <GitHubMark /> View on GitHub
          </LinkButton>
          <LinkButton href={DEMO} size="sm">Try Live Demo</LinkButton>
          <button
            type="button"
            aria-label="Menu"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="focus-ring rounded-md p-2 md:hidden"
          >
            {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </div>
      </div>
      {open && (
        <nav aria-label="Main, small screen" className="flex flex-col border-t border-lp-line px-2 py-2 md:hidden">
          {links}
          <a href={REPO} className="focus-ring rounded-md px-3 py-2.5 text-sm text-lp-soft">View on GitHub</a>
        </nav>
      )}
    </header>
  );
}
