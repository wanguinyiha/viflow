import { describe, expect, it } from "vitest";
import {
  findMatch,
  idKey,
  phoneKey,
  sameName,
  type KnownPerson,
  type ListedPerson,
} from "@/lib/watchlist-match";

const listed = (over: Partial<ListedPerson> = {}): ListedPerson => ({
  fullName: "Peter Njoroge Kamau", idNumber: null, email: null, phone: null, plate: null, ...over,
});
const known = (over: Partial<KnownPerson> = {}): KnownPerson => ({
  names: ["Jane Doe"], idNumbers: [], scannedIdNumbers: [], emails: [], phones: [], plates: [], ...over,
});

describe("names", () => {
  it.each([
    ["Peter Kamau", "KAMAU  peter"],
    ["Peter Njoroge Kamau", "Peter Kamau"],
    ["José O'Brien", "Jose O Brien"],
    ["Wanjiku", "wanjiku"],
  ])("%s is the same as %s", (a, b) => expect(sameName(a, b)).toBe(true));

  it.each([
    ["Peter Kamau", "Peter Mwangi"],
    ["Peter", "Peter Kamau"],
    ["", "Peter Kamau"],
    ["", ""],
  ])("%s is not the same as %s", (a, b) => expect(sameName(a, b)).toBe(false));
});

it("reads one phone number or ID number the same however it is typed", () => {
  expect(new Set(["0712 345 678", "+254712345678", "712-345-678"].map(phoneKey)).size).toBe(1);
  expect(phoneKey("12345")).toBeNull();
  expect(idKey("12-345 678")).toBe("12345678");
  expect(idKey("n/a")).toBeNull();
});

describe("how certain a match is", () => {
  const entry = listed({ idNumber: "12345678", email: "p@x.com", phone: "0712345678", plate: "KDA 123A" });

  it.each<[string, Partial<KnownPerson>, string[]]>([
    ["blocked", { idNumbers: ["12 345 678"] }, ["ID number"]],
    ["blocked", { emails: ["P@X.com"] }, ["email address"]],
    ["possible", { scannedIdNumbers: ["12345678"] }, ["ID photo"]],
    ["possible", { phones: ["+254712345678"] }, ["phone number"]],
    ["possible", { plates: ["kda123a"] }, ["number plate"]],
    ["possible", { names: ["Someone", "Kamau Peter"] }, ["name"]],
  ])("%s by %o", (level, person, by) => {
    expect(findMatch([entry], known(person))).toEqual({
      level, by, name: "Peter Njoroge Kamau", id_ending: "678",
    });
  });

  it("finds nothing for a stranger, or when a detail is missing on both sides", () => {
    expect(findMatch([entry, listed()], known())).toBeNull();
  });

  it("prefers a certain match over an earlier uncertain one", () => {
    const list = [listed({ fullName: "Jane Doe" }), listed({ idNumber: "12345678" })];
    expect(findMatch(list, known({ idNumbers: ["12345678"] }))?.level).toBe("blocked");
  });
});
