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
