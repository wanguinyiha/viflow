import { test, expect } from "@playwright/test";
import { fillStable } from "./helpers";

test("an admin imports rooms from a file, after seeing what it would do", async ({ page }) => {
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), "admin@viflow.com");
  await fillStable(page, page.getByLabel("Password"), "admin123");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
  await page.goto("/dashboard/admin/rooms");

  const choose = (csv: string) =>
    page.getByLabel("CSV file").setInputFiles({
      name: "rooms.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(`block,room_number,floor\n${csv}`),
    });
  const add = page.getByRole("button", { name: "Add rooms" });
  const number = String(Date.now()).slice(-6);

  await page.getByRole("button", { name: "Import rooms" }).click();
  await choose(`Z,${number},first\n`);
  await expect(page.getByText("Line 2: Floor must be a whole number")).toBeVisible();
  await expect(add).toBeDisabled();

  await choose(`A,A-01,1\nZ,${number},3\n`);
  await expect(page.getByText("1 room will be added. 1 room is already here")).toBeVisible();
  await add.click();
  await expect(page.getByText("1 room added")).toBeVisible();
  await expect(page.getByRole("region", { name: "Block Z" }).getByText(`Room ${number}`)).toBeVisible();
});
