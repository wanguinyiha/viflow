import { test, expect } from "@playwright/test";
import { fillStable } from "./helpers";

test("a guard lets a courier in and out without an invitation", async ({ page }) => {
  const courier = `Rider ${Date.now()}`;
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), "guard@viflow.com");
  await fillStable(page, page.getByLabel("Password"), "guard123");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");

  await page.goto("/dashboard/guard/verify");
  await page.getByRole("link", { name: "Delivery without a code" }).click();
  await fillStable(page, page.getByLabel("Who is it for?"), "Tendai");
  await page.getByRole("list", { name: "Residents found" }).getByRole("button").first().click();
  await fillStable(page, page.getByLabel("Courier's name"), courier);
  await fillStable(page, page.getByLabel("Company"), "Glovo");
  await page.getByRole("button", { name: "Let in" }).click();

  const inside = page.getByRole("region", { name: "Couriers inside" });
  await expect(inside).toContainText(courier);
  await expect(inside).toContainText("Tendai Wanjiru");
  await expect(page.getByLabel("Courier's name")).toHaveValue("");

  await inside.getByRole("button", { name: `${courier} has left` }).click();
  await expect(inside.getByText(courier)).toHaveCount(0);
});
