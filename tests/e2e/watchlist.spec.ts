import { test, expect, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

async function login(page: Page, role: "resident" | "guard" | "admin") {
  await page.context().clearCookies();
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), `${role}@viflow.com`);
  await fillStable(page, page.getByLabel("Password"), `${role}123`);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test("a guard is warned about someone on the watchlist, also offline", async ({ page, context }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const email = `watch-${stamp}@example.com`;
  const idNumber = String(stamp).slice(-8);

  await login(page, "resident");
  const { room_id: roomId } = await (await page.request.get("/api/resident/data?type=room")).json();
  const invited = await page.request.post("/api/resident/crud", {
    data: {
      action: "create_invitation",
      visitorEmail: email,
      visitorName: "Unwanted Guest",
      roomId,
      visitStart: new Date().toISOString(),
    },
  });
  expect(invited.status(), await invited.text()).toBe(201);
  const { invitation } = await invited.json();
  const registered = await page.request.post("/api/visitor/register", {
    data: { email, fullName: "Unwanted Guest", idNumber, invitationId: invitation.id, consent: true },
  });
  expect(registered.ok(), await registered.text()).toBe(true);

  await login(page, "admin");
  await page.goto("/dashboard/admin/visitors");
  await page.getByRole("link", { name: "Watchlist" }).click();
  await fillStable(page, page.getByLabel("Full name"), `Listed ${stamp}`);
  await fillStable(page, page.getByLabel("ID number"), idNumber);
  await fillStable(page, page.getByLabel("Reason"), "Damaged a door");
  await page.getByRole("button", { name: "Add to watchlist" }).click();
  await expect(page.getByRole("list", { name: "Watchlist" })).toContainText(idNumber);

  await login(page, "guard");
  await page.goto("/dashboard/guard/verify");
  const verify = async () => {
    await fillStable(page, page.getByPlaceholder("VF-A2B3C"), invitation.visit_code);
    await page.getByRole("button", { name: "Verify", exact: true }).click();
  };
  const warning = page.getByRole("alert").filter({ hasText: "On the watchlist" });
  await page.waitForFunction(
    (code) => localStorage.getItem("viflow_access_snapshot")?.includes(code),
    invitation.visit_code
  );

  await context.setOffline(true);
  await verify();
  await expect(page.getByText("From the signed offline list")).toBeVisible();
  await expect(warning).toContainText("Do not let this person in");
  await expect(page.getByRole("button", { name: "Check In" })).toHaveCount(0);

  await context.setOffline(false);
  await verify();
  await expect(page.getByRole("button", { name: "Deny" })).toBeVisible();
  await expect(warning).toContainText("Do not let this person in");
  await expect(page.getByText("Damaged a door")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Check In" })).toHaveCount(0);

  await page.getByRole("button", { name: "Deny" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Deny" }).click();
  await expect(page.getByText("Last action: denied")).toBeVisible();

  await login(page, "admin");
  await page.getByRole("button", { name: /notifications/i }).first().click();
  await expect(page.getByText("Watchlist: entry denied").filter({ visible: true }).first()).toBeVisible();
  await page.goto("/dashboard/admin/watchlist");
  await page.getByRole("button", { name: `Remove Listed ${stamp}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText(`Listed ${stamp} was removed`)).toBeVisible();
});
