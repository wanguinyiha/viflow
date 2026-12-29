import { afterEach, expect, it, vi } from "vitest";
import { fetchAdminRows, MAX_ROWS } from "@/lib/admin-rows";

afterEach(() => vi.unstubAllGlobals());

/** A server with `count` people that sends at most 200 at a time, as the real one. */
function serverWith(count: number, failingOffset?: number) {
  const people = Array.from({ length: count }, (_, i) => ({ id: String(i) }));
  const fetchMock = vi.fn(async (url: string) => {
    const query = new URL(url, "http://localhost").searchParams;
    const from = Number(query.get("offset"));
    if (from === failingOffset) return new Response("{}", { status: 500 });
    const limit = Math.min(Number(query.get("limit")), 200);
    return Response.json({ users: people.slice(from, from + limit), total: count });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

it.each([[0, 1], [200, 1], [201, 2], [450, 3]])("loads all %i rows in %i requests", async (count, requests) => {
  const fetchMock = serverWith(count);
  const rows = await fetchAdminRows("users", "users");
  expect(new Set(rows.map((row) => row.id)).size).toBe(count);
  expect(fetchMock).toHaveBeenCalledTimes(requests);
});

it("stops at the limit", async () => {
  serverWith(MAX_ROWS + 500);
  expect(await fetchAdminRows("users", "users")).toHaveLength(MAX_ROWS);
});

it("fails as a whole when one request fails, instead of leaving people out", async () => {
  serverWith(450, 400);
  await expect(fetchAdminRows("users", "users")).rejects.toThrow();
});
