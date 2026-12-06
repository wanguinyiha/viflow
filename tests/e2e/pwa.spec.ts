import { test, expect } from "@playwright/test";

test("serves a web app manifest with installable icons", async ({ page }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBeTruthy();
  const res = await page.request.get(href!);
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m.name).toContain("ViFlow");
  expect(m.display).toBe("standalone");
  expect(m.icons.length).toBeGreaterThanOrEqual(3);
});

test("offline fallback page renders", async ({ page }) => {
  await page.goto("/offline");
  await expect(page.getByRole("heading", { name: /you're offline/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /try again/i })).toBeVisible();
});
