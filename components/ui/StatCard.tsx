"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

function useCountUp(value: string | number, duration = 650) {
  const numeric =
    typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value.trim()));
  const target = numeric ? Number(value) : NaN;
  const [display, setDisplay] = useState(0);
  const fromRef = useRef(0);

  useEffect(() => {
    if (!numeric || Number.isNaN(target)) return;

    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = fromRef.current;
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      if (reduce || from === target) {
        setDisplay(target);
        fromRef.current = target;
        return;
      }
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (target - from) * eased));
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        fromRef.current = target;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, numeric, duration]);

  return numeric ? display : value;
}

export default function StatCard({
  label,
  value,
  icon,
  description,
  footer,
  className = "",
}: {
  label: string;
  value: string | number;
  icon?: React.ReactNode;
  description?: string;
  footer?: ReactNode;
  className?: string;
}) {
  const display = useCountUp(value);

  return (
    <div className={`glass hover-lift rounded-card px-5 py-4 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-[11px] uppercase tracking-widest text-ink/65">
          {label}
        </p>
        {icon && (
          <span className="-mt-1 -mr-1 rounded-sm bg-ink/5 p-1.5 text-ink/65">{icon}</span>
        )}
      </div>
      <p className="mt-2.5 font-mono text-[28px] leading-none tracking-tight text-ink">
        {display}
      </p>
      {description && <p className="mt-2 text-xs text-ink/65">{description}</p>}
      {footer && <div className="mt-3 border-t border-ink/10 pt-3">{footer}</div>}
    </div>
  );
}
