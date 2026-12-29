import { fetchJson } from "@/lib/fetch-json";

const PAGE = 200;
/** Enough for every person and room of a large hostel, and months of visits. */
export const MAX_ROWS = 2000;

/**
 * Loads a whole admin list, newest first. The server sends at most 200 rows at
 * a time, so a list that asked only once would silently leave people out.
 */
export async function fetchAdminRows<T extends { id: string }>(type: string, key: string): Promise<T[]> {
  const page = async (offset: number) => {
    const data = await fetchJson<Record<string, unknown>>(
      `/api/admin/data?type=${type}&limit=${PAGE}&offset=${offset}`
    );
    return { rows: data[key] as T[], total: data.total as number };
  };
  const first = await page(0);
  const end = Math.min(first.total, MAX_ROWS);
  const offsets = [];
  for (let offset = PAGE; offset < end; offset += PAGE) offsets.push(offset);
  const rest = await Promise.all(offsets.map(page));
  // A row added in between shifts the pages, so one may come back twice.
  const rows = new Map([first, ...rest].flatMap(({ rows }) => rows).map((row) => [row.id, row]));
  return [...rows.values()];
}
