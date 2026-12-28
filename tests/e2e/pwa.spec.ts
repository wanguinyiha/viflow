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

test("the service worker never stores page data, which is personal and goes stale", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("resident@viflow.com");
  await page.getByLabel("Password").fill("resident123");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto("/dashboard/resident");
  // Hovering prefetches the page data the old worker used to keep.
  await page.getByRole("link", { name: "Favourite Visitors" }).first().hover();
  await page.waitForLoadState("networkidle");

  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
    }
    return urls;
  });
  expect(cached.length).toBeGreaterThan(0);
  expect(cached.filter((url) => url.includes("_rsc=") || url.includes("/api/"))).toEqual([]);
});
