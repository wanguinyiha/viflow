import { expect, it } from "vitest";
import nextConfig from "@/next.config";

it("sends the security headers on every page", async () => {
  const rules = await nextConfig.headers!();
  const all = rules.find((rule) => rule.source === "/(.*)")!;
  const headers = Object.fromEntries(all.headers.map((h) => [h.key, h.value]));

  expect(headers["Strict-Transport-Security"]).toMatch(/max-age=\d{8}/);
  expect(headers["Content-Security-Policy"]).toContain("default-src 'self'");
  expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
  // Only the development server needs eval.
  expect(headers["Content-Security-Policy"]).not.toContain("unsafe-eval");
});

it("does not resize images from other websites or private uploads", () => {
  expect(nextConfig.images?.remotePatterns ?? []).toEqual([]);
  expect(nextConfig.images?.localPatterns).toEqual([
    { pathname: "/images/**", search: "" },
    { pathname: "/screenshots/**", search: "" },
  ]);
});
