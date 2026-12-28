import { describe, it, expect } from "vitest";
import { sameHostel } from "@/lib/tenancy";

describe("sameHostel", () => {
  it("matches rows of the same hostel", () => {
    expect(sameHostel("h1", "h1")).toBe(true);
  });

  it("rejects rows of another hostel", () => {
    expect(sameHostel("h1", "h2")).toBe(false);
  });

  it("gives an actor without a hostel nothing", () => {
    expect(sameHostel(null, "h1")).toBe(false);
    expect(sameHostel(undefined, "h2")).toBe(false);
  });

  it("hides rows without a hostel, even from an actor without one", () => {
    expect(sameHostel("h1", null)).toBe(false);
    expect(sameHostel("h1", undefined)).toBe(false);
    expect(sameHostel(null, null)).toBe(false);
  });
});
