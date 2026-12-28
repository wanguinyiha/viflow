import { randomInt } from "node:crypto";

// No 0/O or 1/I/L: guards type these from a phone screen or read them aloud.
const CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generateVisitCode(): string {
  let code = "VF-";
  for (let i = 0; i < 5; i++) {
    code += CHARS[randomInt(CHARS.length)];
  }
  return code;
}

function localOffset(): string {
  const offset = -new Date().getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, "0");
  const minutes = String(Math.abs(offset) % 60).padStart(2, "0");
  return `${sign}${hours}:${minutes}`;
}

/** Date-only / datetime-local values → TIMESTAMPTZ with the local offset. */
export function toTSTZ(val: string | undefined | null): string | undefined {
  if (!val) return undefined;
  if (val.includes("Z") || val.includes("+") || val.includes("-", 10)) return val;
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return `${val}T00:00:00${localOffset()}`;
  return `${val}:00${localOffset()}`;
}
