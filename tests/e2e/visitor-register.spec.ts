import { test, expect } from "@playwright/test";

test.describe("public visitor registration", () => {
  test("visitor self-registration completes and redirects to login", async ({ page }) => {
    await page.goto("/register");

    await page.locator("#fullName").fill("E2E Visitor Seven");
    await page.locator("#email").fill("e2e-visitor-7@example.com");
    await page.locator("#phone").fill("+254700000001");
    await page.locator("#idNumber").fill("87654321");
    await page.locator("#plate").fill("N/A");

    await page.getByRole("button", { name: "Complete Registration" }).click();

    await expect(page).toHaveURL(/\/login/);
  });
});
