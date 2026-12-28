import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson } from "@/lib/fetch-json";
import { lookupVisit } from "@/lib/guard-lookup";

function serverAnswers(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body, { status })));
}
afterEach(() => vi.unstubAllGlobals());

describe("lookupVisit", () => {
  it("returns the visit when the server finds it", async () => {
    serverAnswers(200, { data: { id: "v1" } });
    expect(await lookupVisit("VF-AAAAA")).toEqual({ kind: "found", visit: { id: "v1" } });
  });

  it("says not found only when the server says so", async () => {
    serverAnswers(200, { data: null });
    expect(await lookupVisit("VF-AAAAA")).toEqual({ kind: "not_found" });
  });

  it("falls back to the offline list when the server is failing or unreachable", async () => {
    serverAnswers(500, { error: "boom" });
    expect(await lookupVisit("VF-AAAAA")).toEqual({ kind: "unavailable" });

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    expect(await lookupVisit("VF-AAAAA")).toEqual({ kind: "unavailable" });
  });

  it("does not use the offline list for a guard who is logged out or refused", async () => {
    serverAnswers(401, { error: "Authentication required" });
    expect((await lookupVisit("VF-AAAAA")).kind).toBe("refused");
    serverAnswers(403, { error: "Insufficient permissions" });
    expect(await lookupVisit("VF-AAAAA")).toEqual({
      kind: "refused",
      message: "Insufficient permissions",
    });
  });
});

it("fetchJson throws on an error answer instead of returning its body", async () => {
  serverAnswers(500, { error: "boom" });
  await expect(fetchJson("/api/x")).rejects.toThrow("500");
});
