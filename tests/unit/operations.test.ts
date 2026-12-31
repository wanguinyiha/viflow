import { afterEach, describe, expect, it, vi } from "vitest";
import { appUrl } from "@/lib/app-url";
import { configProblems } from "@/lib/check-config";
import { alertOperator, reportError } from "@/lib/report-error";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the settings check", () => {
  const good = {
    DATABASE_URL: "postgres://db/viflow",
    AUTH_SECRET: "x".repeat(43),
    AUTH_URL: "https://viflow.test",
    ACCESS_CODE_PRIVATE_KEY: "a",
    ACCESS_CODE_PUBLIC_KEY: "b",
    SMTP_HOST: "mail", SMTP_USER: "u", SMTP_PASSWORD: "p",
  };

  it("accepts complete settings", () => {
    expect(configProblems(good)).toEqual({ fatal: [], warnings: [] });
  });

  it("needs a database address, its own or the one from Netlify", () => {
    const none = { ...good, DATABASE_URL: undefined };
    expect(configProblems(none).fatal).toEqual(["DATABASE_URL is not set."]);
    expect(configProblems({ ...none, NETLIFY_DB_URL: "postgres://netlify/db" }).fatal).toEqual([]);
  });

  it("refuses to run without a secret, also with the one from the example file", () => {
    for (const AUTH_SECRET of [undefined, "", "replace-with-a-long-random-secret"]) {
      expect(configProblems({ ...good, AUTH_SECRET }).fatal).toEqual(["AUTH_SECRET is not set."]);
    }
  });

  it.each([
    ["offline", { ACCESS_CODE_PUBLIC_KEY: "" }],
    ["emails", { SMTP_PASSWORD: undefined }],
    ["https", { AUTH_URL: "http://viflow.test" }],
    ["demo data", { ALLOW_SEED: "true" }],
    ["short", { AUTH_SECRET: "abc" }],
  ])("only warns about %s", (word, change) => {
    const { fatal, warnings } = configProblems({ ...good, ...change });
    expect(fatal).toEqual([]);
    expect(warnings).toEqual([expect.stringContaining(word)]);
  });
});

it("takes the app's address from the running server", () => {
  expect(appUrl({ NEXT_PUBLIC_APP_URL: "https://a.test/", AUTH_URL: "https://b.test" })).toBe("https://a.test");
  expect(appUrl({ AUTH_URL: "https://b.test" })).toBe("https://b.test");
});

describe("error messages to the operator", () => {
  const webhook = () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response());
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("ERROR_WEBHOOK_URL", "https://hooks.test/x");
    return () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)).text);
  };

  it("say where and what kind, but nothing about a visitor", async () => {
    const texts = webhook();
    const cause = Object.assign(new Error("Key (email)=(amara@test) exists"), { code: "23505" });
    await alertOperator("Registration", new Error("insert ... amara@test", { cause }));
    expect(texts()).toEqual(["ViFlow error in Registration: Error 23505"]);
  });

  it("are not repeated for ten minutes, and then count the rest", async () => {
    const texts = webhook();
    for (const at of [0, 1000, 2000, 11 * 60_000]) await alertOperator("Lookup", new Error("x"), at);
    expect(texts()).toEqual([
      "ViFlow error in Lookup: Error",
      "ViFlow error in Lookup: Error (and 2 more since the last message)",
    ]);
  });

  it("stay in the log only when there is no webhook, and never throw", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    reportError("Anything", null);
    expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv("ERROR_WEBHOOK_URL", "https://hooks.test/x");
    await alertOperator("Broken webhook", undefined);
    expect(log).toHaveBeenLastCalledWith("The error webhook could not be reached.");
  });
});
