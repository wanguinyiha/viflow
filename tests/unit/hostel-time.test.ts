import { describe, expect, it } from "vitest";
import {
  formatDate,
  formatDateTime,
  formatTime,
  hostelDay,
  parseHostelTime,
  startOfHostelDay,
} from "@/lib/hostel-time";

// 22:30 UTC on the 24th is already 01:30 on the 25th in Kenya.
const lateEvening = new Date("2030-12-24T22:30:00Z");

describe("Kenyan time, whatever zone the server is in", () => {
  it("knows which day it is in Kenya", () => {
    expect(hostelDay(lateEvening)).toBe("2030-12-25");
    expect(startOfHostelDay(0, lateEvening).toISOString()).toBe("2030-12-24T21:00:00.000Z");
    expect(hostelDay(startOfHostelDay(-24, lateEvening))).toBe("2030-12-01");
    expect(hostelDay(startOfHostelDay(7, lateEvening))).toBe("2031-01-01");
  });

  it.each([
    ["2030-12-25", "2030-12-24T21:00:00.000Z"],
    ["2030-12-25T14:30", "2030-12-25T11:30:00.000Z"],
    ["2030-12-25T14:30:00", "2030-12-25T11:30:00.000Z"],
    ["2030-12-25T14:30:00Z", "2030-12-25T14:30:00.000Z"],
    ["2030-12-25T14:30:00-05:00", "2030-12-25T19:30:00.000Z"],
  ])("reads %s", (typed, expected) => {
    expect(parseHostelTime(typed).toISOString()).toBe(expected);
  });

  it.each(["", "tomorrow", "2030-13-40"])("reports %j as invalid", (typed) => {
    expect(Number.isNaN(parseHostelTime(typed).getTime())).toBe(true);
  });

  it("shows dates and times in Kenyan time", () => {
    expect(formatDate(lateEvening)).toBe("25 Dec 2030");
    expect(formatTime(lateEvening)).toBe("01:30");
    expect(formatDateTime(lateEvening.toISOString())).toBe("25 Dec 2030, 01:30");
  });
});
