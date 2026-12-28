/**
 * All hostels are in Kenya, so a "day" always means a Kenyan day, wherever the
 * server or the browser runs. Kenya is UTC+3 all year (no daylight saving).
 * A hostel in another country would need its own zone on the hostels table.
 */
export const HOSTEL_TIME_ZONE = "Africa/Nairobi";
const OFFSET = "+03:00";
const DAY_MS = 24 * 60 * 60 * 1000;

type DateInput = Date | string | number;

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: HOSTEL_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: HOSTEL_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: HOSTEL_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});

/** The Kenyan calendar day of a moment, as YYYY-MM-DD. */
export function hostelDay(at: DateInput = new Date()): string {
  return dayFormat.format(new Date(at));
}

/** Midnight in Kenya, `days` days from today (negative = in the past). */
export function startOfHostelDay(days = 0, now: Date = new Date()): Date {
  return new Date(new Date(`${hostelDay(now)}T00:00:00${OFFSET}`).getTime() + days * DAY_MS);
}

/**
 * Reads a value typed into a form. Without a zone of its own ("2030-12-25" or
 * "2030-12-25T14:30") it means Kenyan time. Invalid text gives an Invalid Date.
 */
export function parseHostelTime(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00${OFFSET}`);
  if (/T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value)) return new Date(`${value}${OFFSET}`);
  return new Date(value);
}

/** 25 Dec 2030 */
export function formatDate(at: DateInput): string {
  return dateFormat.format(new Date(at));
}

/** 14:30 */
export function formatTime(at: DateInput): string {
  return timeFormat.format(new Date(at));
}

/** 25 Dec 2030, 14:30 */
export function formatDateTime(at: DateInput): string {
  return `${formatDate(at)}, ${formatTime(at)}`;
}
