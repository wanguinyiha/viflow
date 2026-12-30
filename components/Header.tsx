"use client";

import Link from "next/link";
import { useState } from "react";
import Logo from "./ui/Logo";
import ThemeToggle from "./ThemeToggle";

const navLinks = [
  { href: "/how-it-works", label: "How it works" },
  { href: "/#roles", label: "Who it's for" },
  { href: "/help", label: "Help" },
];

export default function Header() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-ink/10 bg-paper/75 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4 md:px-10">
        <Link href="/" className="flex items-center gap-2 focus-ring rounded-sm">
          <Logo size={26} textClassName="text-xl italic tracking-tight text-ink" />
        </Link>

        <nav className="hidden items-center gap-8 font-body text-[15px] text-ink/80 md:flex">
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="focus-ring rounded-sm transition-colors hover:text-ink"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          <a
            href="/login"
            className="press focus-ring rounded-card bg-navy px-5 py-2 font-body text-[15px] font-medium text-on-navy transition-colors hover:bg-navy-light"
          >
            Log in
          </a>
          <button
            type="button"
            aria-label="Menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
            className="focus-ring rounded-sm p-2.5 text-ink/70 hover:text-ink md:hidden"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M3 7h18M3 12h18M3 17h18" />
            </svg>
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          className="glass-strong mx-4 mb-3 flex flex-col rounded-card p-2 md:hidden"
          onClick={() => setMenuOpen(false)}
        >
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="focus-ring rounded-sm px-4 py-3 text-[15px] text-ink/80 transition-colors hover:bg-ink/5 hover:text-ink"
            >
              {link.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
