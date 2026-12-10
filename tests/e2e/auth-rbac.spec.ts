import { test, expect } from "@playwright/test";

async function login(page: import("@playwright/test").Page, email: string, password: string) {
  // After a logout the page is already on /login — a second goto races the
  // pending navigation ("interrupted by another navigation").
  if (!page.url().includes("/login")) await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test.describe("authentication & role based access", () => {
  test("admin is redirected to the admin dashboard", async ({ page }) => {
    await login(page, "admin@viflow.com", "admin123");
    await expect(page).toHaveURL(/\/dashboard\/admin/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Admin Dashboard", { timeout: 15000 });
  });

  test("resident is redirected to the resident dashboard", async ({ page }) => {
    await login(page, "resident@viflow.com", "resident123");
    await expect(page).toHaveURL(/\/dashboard\/resident/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Welcome");
  });

  test("guard is redirected to the guard dashboard", async ({ page }) => {
    await login(page, "guard@viflow.com", "guard123");
    await expect(page).toHaveURL(/\/dashboard\/guard/);
  });

  test("visitor is redirected to the visitor dashboard", async ({ page }) => {
    await login(page, "visitor@viflow.com", "visitor123");
    await expect(page).toHaveURL(/\/dashboard\/visitor/);
  });

  test("resident cannot open the admin dashboard", async ({ page }) => {
    await login(page, "resident@viflow.com", "resident123");
    await page.goto("/dashboard/admin");
    await page.waitForURL("**/dashboard/**");
    await expect(page).toHaveURL(/\/dashboard\/resident/);
  });
});
