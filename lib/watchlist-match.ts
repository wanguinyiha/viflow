/**
 * How a visitor is compared with a hostel's watchlist. An ID number or email
 * address belongs to one person, so those block entry. Names, phones and cars
 * can be shared: they only ask the guard to compare the person's ID.
 */
export interface ListedPerson {
  fullName: string;
  idNumber: string | null;
  email: string | null;
  phone: string | null;
  plate: string | null;
}

/** Everything we know about someone at the gate; people give several names. */
export interface KnownPerson {
  names: string[];
  idNumbers: string[];
  /** Read from the ID photo, which can go wrong. */
  scannedIdNumbers: string[];
  emails: string[];
  phones: string[];
  plates: string[];
}

/** What a guard may see: never the reason, nor the full listed details. */
export interface WatchlistMatch {
  level: "blocked" | "possible";
  by: string[];
  name: string;
  /** The last characters of the listed ID number, to compare with the card. */
  id_ending: string | null;
}

const compact = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Shorter values would match by accident, so they count as missing. */
export const idKey = (value: string) => (compact(value).length >= 4 ? compact(value) : null);
export const plateKey = idKey;
export const emailKey = (value: string) => value.trim().toLowerCase() || null;

/** 0712 345 678, +254712345678 and 712345678 are one number. */
export function phoneKey(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : null;
}

function nameWords(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
}

/** Any order, and a missing middle name still counts: "Kamau Peter" is "Peter N. Kamau". */
export function sameName(a: string, b: string): boolean {
  const [short, long] = [nameWords(a), nameWords(b)].sort((x, y) => x.length - y.length);
  if (short.length === 0) return false;
  if (short.length === 1 && long.length > 1) return false;
  return short.every((word) => long.includes(word));
}

function shares(
  listed: string | null,
  known: string[],
  key: (value: string) => string | null
): boolean {
  const wanted = listed && key(listed);
  return !!wanted && known.some((value) => key(value) === wanted);
}

function compare(entry: ListedPerson, person: KnownPerson): WatchlistMatch | null {
  const certain = [
    shares(entry.idNumber, person.idNumbers, idKey) && "ID number",
    shares(entry.email, person.emails, emailKey) && "email address",
  ].filter((label) => label !== false);
  const unsure = [
    shares(entry.idNumber, person.scannedIdNumbers, idKey) && "ID photo",
    shares(entry.phone, person.phones, phoneKey) && "phone number",
    shares(entry.plate, person.plates, plateKey) && "number plate",
    person.names.some((name) => sameName(entry.fullName, name)) && "name",
  ].filter((label) => label !== false);

  const by = [...certain, ...unsure];
  if (by.length === 0) return null;
  const id = entry.idNumber && idKey(entry.idNumber);
  return {
    level: certain.length > 0 ? "blocked" : "possible",
    by,
    name: entry.fullName,
    id_ending: id ? id.slice(-3) : null,
  };
}

/** The most certain match, or null when nobody on the list resembles them. */
export function findMatch(list: ListedPerson[], person: KnownPerson): WatchlistMatch | null {
  let best: WatchlistMatch | null = null;
  for (const entry of list) {
    const match = compare(entry, person);
    if (!match) continue;
    if (match.level === "blocked") return match;
    if (!best || match.by.length > best.by.length) best = match;
  }
  return best;
}
