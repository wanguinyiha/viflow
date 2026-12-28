import { expect, it } from "vitest";
import { leaveBy } from "@/lib/curfew";

const kenya = (time: string) => new Date(`${time}:00+03:00`);

it.each([
  ["an evening curfew, the same day", "21:00:00", "2030-05-01T14:00", "2030-05-01T21:00"],
  ["let in after the curfew: late at once", "21:00", "2030-05-01T22:00", "2030-05-01T21:00"],
  ["came in just after midnight", "21:00", "2030-05-02T00:10", "2030-05-02T21:00"],
  ["a curfew after midnight", "00:30", "2030-05-01T14:00", "2030-05-02T00:30"],
  ["a curfew after midnight, came in just before it", "00:30", "2030-05-02T00:10", "2030-05-02T00:30"],
  ["no curfew: the end of the visit", null, "2030-05-01T14:00", "2030-05-03T12:00"],
])("%s", (_name, curfew, checkedIn, expected) => {
  const due = leaveBy({
    curfew,
    checkedInAt: kenya(checkedIn),
    visitStart: kenya("2030-05-01T00:00"),
    visitEnd: kenya("2030-05-03T12:00"),
  });
  expect(due.toISOString()).toBe(kenya(expected).toISOString());
});

it("without a curfew or an end, a visit lasts a day", () => {
  const visitStart = kenya("2030-05-01T00:00");
  expect(leaveBy({ curfew: null, checkedInAt: visitStart, visitStart, visitEnd: null })).toEqual(
    kenya("2030-05-02T00:00")
  );
});
