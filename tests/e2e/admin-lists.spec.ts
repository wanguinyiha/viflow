import { expect, test, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

async function login(page: Page) {
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), "admin@viflow.com");
  await fillStable(page, page.getByLabel("Password"), "admin123");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test("the dashboard shows who is inside", async ({ page }) => {
  await login(page);
  const people = Array.from({ length: 10 }, (_, i) => ({
    id: String(i), name: `Visitor ${i}`, host_name: "Joy Resident", block: "A", room_number: "A-101",
    since: new Date(Date.now() - 3_600_000).toISOString(),
  }));
  await page.route("**/api/admin/inside", (route) => route.fulfill({ json: { people } }));
  await page.goto("/dashboard/admin");
  const board = page.getByRole("region", { name: /Inside now/ });
  await expect(board.getByRole("heading")).toContainText("10");
  await expect(board.getByRole("listitem")).toHaveCount(8);
  await board.getByRole("button", { name: "Show all 10" }).click();
  await expect(board.getByRole("listitem")).toHaveCount(10);

  // The board keeps the last known list when the connection is gone.
  await page.unroute("**/api/admin/inside");
  await page.route("**/api/admin/inside", (route) => route.abort());
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(board.getByRole("status")).toContainText("Could not be updated");
  await expect(board.getByText("Visitor 0")).toBeVisible();
});

test("an admin searches the audit log and opens a line with the keyboard", async ({ page }) => {
  await login(page);
  // Saving a setting leaves one line in the log that is about privacy.
  await page.request.patch("/api/admin/settings", { data: { idPhotoDays: 90 } });
  await page.goto("/dashboard/admin/audit");
  await fillStable(page, page.getByRole("searchbox"), "id photo days");
  await expect(page.getByText(/^[1-9]\d* entr(y|ies)$/)).toBeVisible();
  await expect(page.getByRole("row")).not.toHaveCount(0);
  await page.getByRole("row").nth(1).press("Enter");
  await expect(page.getByText("Audit Log Details")).toBeVisible();

  await page.keyboard.press("Escape");
  await fillStable(page, page.getByRole("searchbox"), "nothing like this");
  await expect(page.getByText("Nothing matches your search.")).toBeVisible();
});
