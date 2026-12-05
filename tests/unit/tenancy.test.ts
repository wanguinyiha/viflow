import { describe, it, expect } from "vitest";
import { sameHostel } from "@/lib/tenancy";

describe("sameHostel", () => {
  it("matches rows of the same hostel", () => {
    expect(sameHostel("h1", "h1")).toBe(true);
  });

  it("rejects rows of another hostel", () => {
    expect(sameHostel("h1", "h2")).toBe(false);
  });

  it("lets an unscoped actor see everything (super_admin / legacy)", () => {
    expect(sameHostel(null, "h1")).toBe(true);
    expect(sameHostel(undefined, "h2")).toBe(true);
  });

  it("keeps NULL-hostel rows visible to scoped actors (pre-migration data)", () => {
    expect(sameHostel("h1", null)).toBe(true);
    expect(sameHostel("h1", undefined)).toBe(true);
  });
});
