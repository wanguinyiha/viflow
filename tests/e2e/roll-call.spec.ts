import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

async function login(page: Page, role: "admin") {
  await page.context().clearCookies();
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), `${role}@viflow.com`);
  await fillStable(page, page.getByLabel("Password"), `${role}123`);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test("an admin sets a curfew and downloads the roll call", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/dashboard/admin/settings");
  const curfew = page.getByLabel("Visitors must leave by");
  const next = (await curfew.inputValue()) === "21:30" ? "22:00" : "21:30";
  await fillStable(page, curfew, next);
  await page.getByRole("button", { name: "Save curfew" }).click();
  await expect(page.getByText("Curfew saved")).toBeVisible();
  await page.reload();
  await expect(curfew).toHaveValue(next);

  await page.goto("/dashboard/admin");
  await page.getByRole("link", { name: "Roll call" }).click();
  await expect(page.getByText(/residents? lives? here/)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download list" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^roll-call-.*\.csv$/);
  const text = await readFile(await file.path(), "utf8");
  expect(text).toContain("Safe,Type,Name,Phone");
  expect(text).toContain("Resident,");
});
