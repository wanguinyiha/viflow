import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const base = "http://localhost:3000";
const out = process.env.SHOTS_DIR ?? "shots";
const visitId = process.env.VISIT_ID ?? "";
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

async function shot(name) {
  await page.waitForTimeout(900);
  const slug =
    new URL(page.url()).pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home";
  const heading = (await page.locator("h1").first().textContent().catch(() => "")) ?? "";
  await page.screenshot({ path: `${out}/${name}__${slug}.png` });
  console.log(`shot ${name} -> ${page.url()} | h1=${heading.trim()}`);
}

await page.goto(`${base}/`);
await shot("01-landing");

await page.goto(`${base}/login`);
await shot("02-login");

await page.getByLabel("Email").fill("admin@viflow.com");
await page.getByLabel("Password").fill("admin123");
await page.getByRole("button", { name: "Log in" }).click();
await page.waitForURL("**/dashboard/**");
await shot("03-admin-dashboard");

await page.goto(`${base}/dashboard/admin/rooms`);
await shot("04-admin-rooms");

await page.goto(`${base}/dashboard/admin/reports`);
await shot("05-admin-reports");

await page.context().clearCookies();
await page.goto(`${base}/login`);
await page.getByLabel("Email").fill("guard@viflow.com");
await page.getByLabel("Password").fill("guard123");
await page.getByRole("button", { name: "Log in" }).click();
await page.waitForURL("**/dashboard/**");
await page.goto(`${base}/dashboard/guard/verify`);
await shot("06-guard-verify");

await page.context().clearCookies();
await page.goto(`${base}/register`);
await shot("07-visitor-register");

if (visitId) {
  await page.goto(`${base}/pass/${visitId}`);
  await shot("08-pass");
}

await browser.close();
