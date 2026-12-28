import { beforeEach, describe, expect, it, vi } from "vitest";
import { SNAPSHOT_STORAGE_KEY } from "@/lib/access-code";
import { signOut } from "@/lib/auth";

const { nextAuthSignOut } = vi.hoisted(() => ({ nextAuthSignOut: vi.fn() }));
vi.mock("next-auth/react", () => ({ signIn: vi.fn(), signOut: nextAuthSignOut }));

const removeItem = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("localStorage", { removeItem });
});

describe("signOut", () => {
  it("removes the guard snapshot and cached private pages, keeping the offline page", async () => {
    const deleted: string[] = [];
    const paths = ["/offline", "/_next/static/a.js", "/dashboard/guard/verify", "/pass/1"];
    const cache = {
      keys: async () => paths.map((path) => ({ url: `http://localhost${path}?x=1` })),
      delete: async ({ url }: { url: string }) => deleted.push(new URL(url).pathname),
    };
    vi.stubGlobal("caches", { keys: async () => ["viflow-v1"], open: async () => cache });

    await signOut();
    expect(removeItem).toHaveBeenCalledWith(SNAPSHOT_STORAGE_KEY);
    expect(deleted).toEqual(["/dashboard/guard/verify", "/pass/1"]);
    expect(nextAuthSignOut).toHaveBeenCalledOnce();
  });

  it("still logs out when browser storage is blocked", async () => {
    vi.stubGlobal("caches", undefined);
    await signOut();
    expect(nextAuthSignOut).toHaveBeenCalledOnce();
  });
});
