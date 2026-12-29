"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

interface SlideOverProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

export default function SlideOver({ open, onClose, title, children }: SlideOverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      document.body.style.overflow = "hidden";
      let alive = true;
      const raf = requestAnimationFrame(() => {
        if (!alive) return;
        setMounted(true);
        requestAnimationFrame(() => {
          if (alive) setVisible(true);
        });
      });
      return () => {
        alive = false;
        cancelAnimationFrame(raf);
        document.body.style.overflow = "";
      };
    }
    document.body.style.overflow = "";
    const raf = requestAnimationFrame(() => setVisible(false));
    const timer = setTimeout(() => setMounted(false), 320);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [open]);

  useEffect(() => () => { document.body.style.overflow = ""; }, []);

  if (!mounted) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className={`absolute inset-0 bg-navy/30 transition-opacity duration-300 ${
          visible ? "opacity-100" : "opacity-0"
        }`}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative ml-auto flex h-full w-full max-w-lg flex-col bg-paper shadow-xl transition-transform duration-300 ${
          visible ? "translate-x-0" : "translate-x-full"
        }`}
        style={{ transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)" }}
      >
        <div className="flex items-center justify-between border-b border-ink/10 px-6 py-4">
          <h2 className="font-display text-xl text-ink">{title}</h2>
          <button onClick={onClose} className="focus-ring rounded-sm p-1 text-ink/65 hover:text-ink" aria-label="Close">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M15 5L5 15M5 5l10 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-4">{children}</div>
      </div>
    </div>
  );
}
