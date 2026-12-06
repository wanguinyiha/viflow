// Production smoke: SW registers, manifest serves, offline navigation
// falls back to /offline. Requires a running production server.
// Usage: node scripts/pwa-smoke.mjs  (BASE_URL=http://127.0.0.1:3000)
import { chromium } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();

await page.goto(base + "/");
const swReady = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.ready;
  return !!reg.active;
});
console.log("1. service worker active:", swReady);

const href = await page.locator('link[rel="manifest"]').getAttribute("href");
const man = await page.request.get(new URL(href, base).toString());
const mj = await man.json();
console.log("2. manifest:", man.status(), "| name:", mj.name, "| icons:", mj.icons.length);

const sw = await page.request.get(base + "/sw.js");
console.log("3. sw.js:", sw.status(), "| cache-control:", sw.headers()["cache-control"]);

const theme = await page.locator('meta[name="theme-color"]').getAttribute("content");
console.log("4. theme-color:", theme);

await context.setOffline(true);
await page.goto(base + "/how-it-works");
const heading = await page.locator("h1").first().textContent();
console.log("5. offline nav -> h1:", JSON.stringify(heading));
await context.setOffline(false);

await browser.close();
