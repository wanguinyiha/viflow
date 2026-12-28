import { test, expect, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), email);
  await fillStable(page, page.getByLabel("Password"), password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test("a new resident asks to join, is approved, and is locked out once deactivated", async ({
  browser,
  page: resident,
}) => {
  test.setTimeout(120_000);
  const email = `newcomer-${Date.now()}@example.com`;
  const fullName = `Newcomer ${Date.now()}`;
  const created = await resident.request.post("/api/auth/register", {
    data: { fullName, email, password: "secret123", role: "resident", consent: true },
  });
  expect(created.status()).toBe(201);

  await login(resident, email, "secret123");
  // Every resident page leads to the form until someone approves them.
  await resident.goto("/dashboard/resident/invitations/new");
  await expect(resident.getByRole("heading", { name: "Join your hostel" })).toBeVisible();
  await resident.goto("/dashboard/resident");
  await resident.getByLabel("Hostel", { exact: true }).selectOption({ label: "Viflow Demo Hostel" });
  await fillStable(resident, resident.getByLabel("Room", { exact: true }), "Block B, room 10");
  await resident.getByRole("button", { name: "Send request" }).click();
  await expect(resident.getByRole("heading", { name: "Waiting for approval" })).toBeVisible();

  const admin = await (await browser.newContext()).newPage();
  await login(admin, "admin@viflow.com", "admin123");
  await admin.goto("/dashboard/admin/residents");
  const request = admin.getByRole("listitem").filter({ hasText: email });
  await expect(request).toContainText("Block B, room 10");
  await request.getByRole("button", { name: "Approve" }).click();
  const free = admin.locator("#approve-room option:not([disabled])").last();
  await admin.locator("#approve-room").selectOption((await free.getAttribute("value"))!);
  await admin.getByRole("button", { name: "Approve and assign room" }).click();
  await expect(admin.getByText("Resident approved")).toBeVisible();
  await expect(admin.getByRole("row").filter({ hasText: email })).toBeVisible();

  await resident.getByRole("button", { name: "Check again" }).click();
  await expect(resident.getByText("Your Room")).toBeVisible();

  // The Rooms page names who lives in each room and lets the admin set its size.
  await admin.goto("/dashboard/admin/rooms");
  await fillStable(admin, admin.getByPlaceholder("Search rooms or residents…"), fullName);
  const room = admin.getByRole("button").filter({ hasText: fullName });
  await room.click();
  await fillStable(admin, admin.getByLabel("Places in this room"), "1");
  await admin.getByRole("button", { name: "Save", exact: true }).click();
  await expect(room).toContainText("Full");

  await admin.goto("/dashboard/admin/users");
  const row = admin.getByRole("row").filter({ hasText: email });
  await row.getByRole("button", { name: "Deactivate" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(row.getByText("Deactivated")).toBeVisible();

  await resident.goto("/dashboard/resident");
  await expect(resident).toHaveURL(/\/login/);
});
