import { test, expect, type Page } from "@playwright/test";

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test.describe("guard visitor verification", () => {
  test("guard receives a not-found response for an unknown visit code", async ({ page }) => {
    await login(page, "guard@viflow.com", "guard123");
    await page.goto("/dashboard/guard/verify");

    await page.getByPlaceholder("VF-A1B2").fill("VF-QQQQQ");
    await page.getByRole("button", { name: "Verify" }).click();

    await expect(page.getByText("No visit found with that code.")).toBeVisible();
  });
});
