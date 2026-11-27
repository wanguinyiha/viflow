import { describe, it, expect } from "vitest";
import { generateVisitCode } from "@/lib/api/invitations";

describe("generateVisitCode", () => {
  it("starts with the VF- prefix", () => {
    expect(generateVisitCode()).toMatch(/^VF-/);
  });

  it("is exactly 8 characters long", () => {
    expect(generateVisitCode()).toHaveLength(8);
  });

  it("uses only unambiguous characters (no I, O, 0, 1)", () => {
    expect(generateVisitCode()).toMatch(/^VF-[A-HJ-NP-Z2-9]{5}$/);
  });

  it("produces mostly unique codes across 1000 runs", () => {
    const codes = new Set<string>();
    for (let i = 0; i < 1000; i++) codes.add(generateVisitCode());
    expect(codes.size).toBeGreaterThanOrEqual(990);
  });
});