import { expect, it } from "vitest";
import { csvPhone, toCsv } from "@/lib/csv";

it("quotes what would break a row and disarms formulas", () => {
  expect(toCsv([["Kamau, P", 'the "boss"', "Ann"], ["=1+1", "@x", "-2"], []])).toBe(
    `\uFEFF"Kamau, P","the ""boss""",Ann\r\n'=1+1,'@x,'-2\r\n\r\n`
  );
});

it.each([
  ["0712345678", "0712 345 678"],
  ["+254 712-345678", "0712 345 678"],
  ["254712345678", "0712 345 678"],
  ["+44 20 7946 0000", "+44 20 7946 0000"],
  [null, ""],
])("writes phone %j as %j", (phone, expected) => expect(csvPhone(phone)).toBe(expected));
