import { test, expect, type Page } from "@playwright/test";

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

async function logout(page: Page) {
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL("**/login");
}

test.describe("resident invitation creation", () => {
  test("resident creates an invitation and is redirected to the list", async ({ page }) => {
    test.setTimeout(180000);
    await login(page, "admin@viflow.com", "admin123");
    const seedResponse = await page.request.post("/api/seed", { timeout: 180000 });
    expect(seedResponse.status()).toBe(200);
    await logout(page);

    await login(page, "resident@viflow.com", "resident123");
    await page.goto("/dashboard/resident/invitations/new");

    await page.locator("#email").fill("e2e-visitor-9@example.com");
    await page.locator("#name").fill("E2E Visitor Nine");
    await page.locator("#arrival").fill("2030-12-25");
    await page.locator("#reason").fill("E2E test visit");
    await page.locator("#plate").fill("N/A");

    await page.getByRole("button", { name: "Send Invitation" }).click();

    await expect(page).toHaveURL("**/dashboard/resident/invitations");
  });
});
