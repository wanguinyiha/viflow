import { test, expect, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), email);
  await fillStable(page, page.getByLabel("Password"), password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test.describe("when the server fails", () => {
  test("the admin dashboard shows an error instead of numbers, and can retry", async ({ page }) => {
    await login(page, "admin@viflow.com", "admin123");
    await page.route("**/api/admin/data**", (route) =>
      route.fulfill({ status: 500, json: { error: "Internal error" } })
    );
    await page.goto("/dashboard/admin");
    await expect(page.getByText("Could not load the dashboard")).toBeVisible();
    await expect(page.getByText("Total Visitors")).toHaveCount(0);

    await page.unroute("**/api/admin/data**");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Total Visitors")).toBeVisible();
  });

  test("a failed action shows a message on screen", async ({ page }) => {
    await login(page, "admin@viflow.com", "admin123");
    await page.route("**/api/me/password-reset", (route) =>
      route.fulfill({ status: 502, json: { error: "The reset email could not be sent." } })
    );
    await page.goto("/dashboard/admin/settings");
    await page.getByRole("button", { name: "Change Password" }).click();
    await expect(page.getByText("The reset email could not be sent.")).toBeVisible();
  });

  test("the guard page falls back to the offline list", async ({ page }) => {
    await login(page, "guard@viflow.com", "guard123");
    await page.goto("/dashboard/guard/verify");
    await page.waitForFunction(() => !!localStorage.getItem("viflow_access_snapshot"));
    await page.route("**/api/guard/data?type=search**", (route) =>
      route.fulfill({ status: 500, json: { error: "Internal error" } })
    );

    await fillStable(page, page.getByPlaceholder("VF-A2B3C"), "VF-QQQQQ");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText("Code not found in the offline snapshot.")).toBeVisible();
  });
});
