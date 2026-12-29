import { test, expect } from "@playwright/test";
import { fillStable } from "./helpers";

test("an admin chooses how long ID photos are kept", async ({ page }) => {
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), "admin@viflow.com");
  await fillStable(page, page.getByLabel("Password"), "admin123");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");

  await page.goto("/dashboard/admin/settings");
  const days = page.getByLabel("Days to keep photos of visitors and their IDs");
  const next = (await days.inputValue()) === "45" ? "60" : "45";
  await fillStable(page, days, next);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Setting saved")).toBeVisible();
  await page.reload();
  await expect(days).toHaveValue(next);
});
