// How long a guard waits for a visitor on a phone, see README.md here. Uses the
// database filled by prepare.mts and must run in the same folder as the server.
import { mkdir, rm } from "node:fs/promises";
import crypto from "node:crypto";
import { chromium, devices } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
const LOOKUPS = 20;
// What Lighthouse calls "slow 4G", and an ordinary 4G connection.
const NETWORKS = { "slow 4G": { mbit: 1.6, latency: 150 }, "4G": { mbit: 9, latency: 60 } };

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
if (!db.database?.endsWith("_load")) {
  console.error('DATABASE_URL must name the database that prepare.mts filled; it ends in "_load".');
  process.exit(1);
}

// Two photographs in the size in which phones send them (lib/photo-quality.ts).
const files = [];
async function addPhoto(kind, source, width) {
  const name = `${crypto.randomUUID()}.jpg`;
  await mkdir(`uploads/${kind}`, { recursive: true });
  const target = `uploads/${kind}/${name}`;
  files.push(target);
  const { size } = await sharp(source).resize(width, (width / 4) * 3).jpeg({ quality: 85 }).toFile(target);
  console.log(`${kind}: ${Math.round(size / 1024)} KB`);
  return `/api/uploads/${kind}/${name}`;
}

const middle = (times) => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];

await db.connect();
const browser = await chromium.launch();
try {
  const selfie = await addPhoto("visitor-photos", "public/images/visitor-arriving.jpg", 1000);
  const card = await addPhoto("id-documents", "public/images/hostel-exterior.jpg", 1600);
  await db.query(`update visitor_profiles set photo_url = $1, id_document_url = $2`, [selfie, card]);

  const context = await browser.newContext({ ...devices["Pixel 5"], baseURL: BASE_URL });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill("guard1@load.test");
  await page.getByLabel("Password").fill("load-test");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/guard");
  await page.goto("/dashboard/guard/verify", { waitUntil: "networkidle" });

  const phone = await context.newCDPSession(page);
  await phone.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await phone.send("Network.enable");

  let next = 100;
  for (const [network, { mbit, latency }] of Object.entries(NETWORKS)) {
    const bytes = (mbit * 1_000_000) / 8;
    await phone.send("Network.emulateNetworkConditions", {
      offline: false, latency, downloadThroughput: bytes, uploadThroughput: bytes / 2,
    });
    const details = [];
    const photos = [];
    for (let i = 0; i < LOOKUPS; i++) {
      const code = `T-${next++}`;
      await page.getByPlaceholder("VF-A2B3C").fill(code);
      const start = performance.now();
      await page.getByRole("button", { name: "Verify", exact: true }).click();
      await page.getByText(`Visit Code: ${code}`).waitFor();
      details.push(performance.now() - start);
      await page.waitForFunction(() => {
        const shown = [...document.querySelectorAll('[aria-label="Photo check"] img')];
        return shown.length === 2 && shown.every((img) => img.complete && img.naturalWidth > 0);
      });
      photos.push(performance.now() - start);
    }
    const ms = (times) => `${Math.round(middle(times))} / ${Math.round(Math.max(...times))} ms`;
    console.log(`${network}: details ${ms(details)}, both photos ${ms(photos)} (middle / slowest of ${LOOKUPS})`);
  }
} finally {
  await browser.close();
  await db.end();
  await Promise.all(files.map((file) => rm(file, { force: true })));
}
