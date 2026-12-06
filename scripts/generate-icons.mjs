// Renders public/icon.svg to the PNG sizes the PWA manifest references.
// Usage: node scripts/generate-icons.mjs
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const svg = readFileSync(join(root, "public", "icon.svg"), "utf8");

async function render(browser, size, outFile, { square = false } = {}) {
  const source = square ? svg.replace(/ rx="\d+"/, "") : svg;
  const sized = source.replace("<svg ", `<svg width="${size}" height="${size}" `);
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    `<!doctype html><html><body style="margin:0">${sized}</body></html>`
  );
  await page.screenshot({ path: join(root, "public", outFile) });
  await page.close();
  console.log(`wrote public/${outFile} (${size}x${size})`);
}

const browser = await chromium.launch();
await render(browser, 192, "icon-192.png");
await render(browser, 512, "icon-512.png");
await render(browser, 512, "icon-maskable-512.png", { square: true });
await render(browser, 180, "apple-touch-icon.png", { square: true });
await browser.close();
