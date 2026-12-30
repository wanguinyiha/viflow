import { expect, test } from "@playwright/test";

test("the home page shows the guard's phone online and offline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("even when the Wi-Fi drops");
  await expect(page.getByAltText(/Guard's phone online/)).toBeVisible();

  const offline = page.getByRole("button", { name: "Simulate Offline" });
  await offline.click();
  await expect(offline).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status")).toHaveText("0 bars · Signature verified locally via Ed25519");
  await expect(page.getByRole("img", { name: /Guard's phone offline/ })).toBeVisible();

  await page.getByRole("button", { name: "Online", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Connected");
});

test("the four roles can be opened with the mouse and the keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Guard" }).click();
  await expect(page.getByRole("tabpanel", { name: "Guard" })).toBeVisible();
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Admin" })).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: "Admin" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tabpanel", { name: "Resident" })).toBeVisible();
});

test("every picture on the home page loads, and nothing is wider than a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  for (const role of ["Resident", "Visitor", "Guard", "Admin"]) {
    await page.getByRole("tab", { name: role }).click();
    for (const picture of await page.getByRole("tabpanel").locator("img").all()) {
      await picture.scrollIntoViewIfNeeded();
      await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
  await expect(page.locator('a[href*="github"]')).toHaveCount(0);
  await page.getByRole("link", { name: "Try the live demo" }).click();
  await expect(page).toHaveURL(/\/login$/);
});
