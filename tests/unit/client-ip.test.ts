import { afterEach, describe, expect, it, vi } from "vitest";
import { clientIp, ipGroup } from "@/lib/client-ip";

const from = (value?: string) => clientIp(new Headers(value ? { "x-forwarded-for": value } : {}));
afterEach(() => vi.unstubAllEnvs());

describe("the address of a request", () => {
  it("is what our own proxy saw, not what the sender claims", () => {
    expect(from("9.9.9.9")).toBe("9.9.9.9");
    expect(from("1.1.1.1, 2.2.2.2, 9.9.9.9")).toBe("9.9.9.9");
    expect(from()).toBeNull();
    expect(from(" , ")).toBeNull();
  });

  it("skips as many of our proxies as there are", () => {
    vi.stubEnv("TRUSTED_PROXY_COUNT", "2");
    expect(from("1.1.1.1, 9.9.9.9, 10.0.0.1")).toBe("9.9.9.9");
    expect(from("9.9.9.9")).toBe("9.9.9.9");
  });

  it.each(["", "0", "-3", "many"])("falls back to one proxy for the setting %j", (value) => {
    vi.stubEnv("TRUSTED_PROXY_COUNT", value);
    expect(from("1.1.1.1, 9.9.9.9")).toBe("9.9.9.9");
  });
});

describe("what attempts are counted by", () => {
  it.each([
    [null, "unknown"],
    ["9.9.9.9", "9.9.9.9"],
    ["9.9.9.9:4711", "9.9.9.9"],
    ["::ffff:9.9.9.9", "9.9.9.9"],
    ["2001:DB8:1:2:3:4:5:6", "2001:db8:1:2"],
    ["2001:db8:1:2::9", "2001:db8:1:2"],
    ["2001:db8::9", "2001:db8:0:0"],
    ["::1", "0:0:0:0"],
  ])("%s counts as %s", (ip, group) => expect(ipGroup(ip)).toBe(group));
});
