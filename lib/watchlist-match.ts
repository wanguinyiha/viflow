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
export const sameName = (a: string, b: string) => sameWords(nameWords(a), nameWords(b));

function sameWords(a: string[], b: string[]): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length === 0) return false;
  if (short.length === 1 && long.length > 1) return false;
  return short.every((word) => long.includes(word));
}

const keysOf = (values: string[], key: (value: string) => string | null) =>
  new Set(values.map(key).filter((value) => value !== null));

/**
 * Prepares a list for comparing many people with it: the offline list compares
 * hundreds at once, and the server can do nothing else in the meantime. The
 * result gives the most certain match, or null when nobody resembles them.
 */
export function watchlistMatcher(list: ListedPerson[]) {
  const entries = list.map((entry) => ({
    name: entry.fullName,
    words: nameWords(entry.fullName),
    id: entry.idNumber && idKey(entry.idNumber),
    email: entry.email && emailKey(entry.email),
    phone: entry.phone && phoneKey(entry.phone),
    plate: entry.plate && plateKey(entry.plate),
  }));

  return (person: KnownPerson): WatchlistMatch | null => {
    const names = person.names.map(nameWords);
    const ids = keysOf(person.idNumbers, idKey);
    const scannedIds = keysOf(person.scannedIdNumbers, idKey);
    const emails = keysOf(person.emails, emailKey);
    const phones = keysOf(person.phones, phoneKey);
    const plates = keysOf(person.plates, plateKey);

    let best: WatchlistMatch | null = null;
    for (const entry of entries) {
      const certain = [
        entry.id && ids.has(entry.id) && "ID number",
        entry.email && emails.has(entry.email) && "email address",
      ].filter((label) => !!label) as string[];
      const unsure = [
        entry.id && scannedIds.has(entry.id) && "ID photo",
        entry.phone && phones.has(entry.phone) && "phone number",
        entry.plate && plates.has(entry.plate) && "number plate",
        names.some((name) => sameWords(entry.words, name)) && "name",
      ].filter((label) => !!label) as string[];

      const by = [...certain, ...unsure];
      if (by.length === 0) continue;
      const match: WatchlistMatch = {
        level: certain.length > 0 ? "blocked" : "possible",
        by,
        name: entry.name,
        id_ending: entry.id ? entry.id.slice(-3) : null,
      };
      if (match.level === "blocked") return match;
      if (!best || by.length > best.by.length) best = match;
    }
    return best;
  };
}

/** The same for one person. */
export const findMatch = (list: ListedPerson[], person: KnownPerson) =>
  watchlistMatcher(list)(person);
