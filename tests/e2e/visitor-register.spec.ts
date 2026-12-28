import { test, expect } from "@playwright/test";
import { fillStable } from "./helpers";

const fields: Array<[string, string]> = [
  ["#fullName", "E2E Visitor Seven"],
  // Unique per run: an address that already has an account must log in instead.
  ["#email", `e2e-visitor-${Date.now()}@example.com`],
  ["#phone", "+254700000001"],
  ["#idNumber", "87654321"],
  ["#plate", "N/A"],
];

test.describe("public visitor registration", () => {
  test("visitor self-registration completes and redirects to login", async ({ page }) => {
    await page.goto("/register");

    for (const [selector, value] of fields) await fillStable(page, selector, value);
    // Late hydration can reset an earlier field while later ones are being
    // filled — re-check everything right before submitting.
    for (const [selector, value] of fields) await fillStable(page, selector, value);
    await page.locator("#consent").check();

    await page.getByRole("button", { name: "Complete Registration" }).click();

    await expect(page).toHaveURL(/\/login/, { timeout: 30000 });
  });
});
