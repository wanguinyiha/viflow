/**
 * Writes a file that Excel opens correctly. Names come from the public, and a
 * spreadsheet runs a cell that starts with one of these signs as a formula.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",;\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: string[][]): string {
  // The invisible first character tells Excel that this is UTF-8.
  return "\uFEFF" + rows.map((row) => row.map(cell).join(",") + "\r\n").join("");
}

/** "0712 345 678": with the spaces, Excel keeps the first zero. */
export function csvPhone(phone: string | null): string {
  if (!phone) return "";
  const local = phone.replace(/[\s()-]/g, "").replace(/^\+?254(?=\d{9}$)/, "0");
  return /^0\d{9}$/.test(local)
    ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`
    : phone;
}
