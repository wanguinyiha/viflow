import { test, expect } from "@playwright/test";
import { fillStable } from "./helpers";

test.describe("public visitor registration", () => {
  test("visitor self-registration completes and redirects to login", async ({ page }) => {
    await page.goto("/register");

    await fillStable(page, "#fullName", "E2E Visitor Seven");
    await fillStable(page, "#email", "e2e-visitor-7@example.com");
    await fillStable(page, "#phone", "+254700000001");
    await fillStable(page, "#idNumber", "87654321");
    await fillStable(page, "#plate", "N/A");

    await page.getByRole("button", { name: "Complete Registration" }).click();

    await expect(page).toHaveURL(/\/login/, { timeout: 30000 });
  });
});
