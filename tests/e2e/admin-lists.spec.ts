import { expect, test, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

async function login(page: Page) {
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), "admin@viflow.com");
  await fillStable(page, page.getByLabel("Password"), "admin123");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test("the dashboard shows who is inside and who is late", async ({ page }) => {
  await login(page);
  const person = (id: string, name: string, leave: number) => ({
    id, name, phone: null, host_name: "Joy Resident", host_phone: null, block: "A", room_number: "A-101",
    since: new Date(Date.now() - 3_600_000).toISOString(), leave_by: new Date(Date.now() + leave).toISOString(),
  });
  await page.route("**/api/admin/roll-call", (route) =>
    route.fulfill({
      json: {
        visitors: [person("1", "On Time", 3_600_000), person("2", "Too Late", -3_600_000)],
        deliveries: [],
        resident_count: 1,
      },
    })
  );
  await page.goto("/dashboard/admin");
  const board = page.getByRole("region", { name: /Inside now/ });
  await expect(board.getByRole("heading")).toContainText("2");
  await expect(board.getByRole("alert")).toContainText("1 person should have left already.");
  await expect(board.getByRole("listitem").first()).toContainText("Too Late");

  // The board keeps the last known list when the connection is gone.
  await page.unroute("**/api/admin/roll-call");
  await page.route("**/api/admin/roll-call", (route) => route.abort());
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(board.getByRole("status")).toContainText("Could not be updated");
  await expect(board.getByText("On Time")).toBeVisible();
});

test("an admin searches the audit log and opens a line with the keyboard", async ({ page }) => {
  await login(page);
  await page.request.get("/api/admin/roll-call?format=csv");
  await page.goto("/dashboard/admin/audit");
  await fillStable(page, page.getByRole("searchbox"), "roll call");
  await expect(page.getByText(/^[1-9]\d* entr(y|ies)$/)).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(2);
  await page.getByRole("row").nth(1).press("Enter");
  await expect(page.getByText("Audit Log Details")).toBeVisible();

  await page.keyboard.press("Escape");
  await fillStable(page, page.getByRole("searchbox"), "nothing like this");
  await expect(page.getByText("Nothing matches your search.")).toBeVisible();
});
