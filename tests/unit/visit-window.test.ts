import { describe, expect, it } from "vitest";
import { checkVisitWindow } from "@/lib/visit-window";

const at = (time: string) => new Date(`2030-01-${time}:00Z`);
const start = at("10T10:00");

describe("checkVisitWindow", () => {
  it.each([
    ["more than an hour early", at("10T08:59"), "This visit has not started yet"],
    ["one hour early", at("10T09:00"), null],
    ["just before the end", at("10T11:59"), null],
    ["at the end", at("10T12:00"), "This visit has expired"],
  ])("with an end date: %s", (_name, now, expected) => {
    expect(checkVisitWindow(start, at("10T12:00"), now)).toBe(expected);
  });

  it("lasts 24 hours without an end date", () => {
    expect(checkVisitWindow(start, null, at("11T09:59"))).toBeNull();
    expect(checkVisitWindow(start, null, at("11T10:00"))).toBe("This visit has expired");
  });
});
