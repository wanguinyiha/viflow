import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

async function login(page: Page, role: "resident" | "guard") {
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), `${role}@viflow.com`);
  await fillStable(page, page.getByLabel("Password"), `${role}123`);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

/** A registered visitor who may come in right now; returns the visit code. */
async function inviteForNow(request: APIRequestContext): Promise<string> {
  const { room_id: roomId } = await (await request.get("/api/resident/data?type=room")).json();
  const email = `offline-${Date.now()}@example.com`;
  const invited = await request.post("/api/resident/crud", {
    data: {
      action: "create_invitation",
      visitorEmail: email,
      visitorName: "Offline Guest",
      roomId,
      visitStart: new Date().toISOString(),
    },
  });
  expect(invited.status(), await invited.text()).toBe(201);
  const { invitation } = await invited.json();
  const registered = await request.post("/api/visitor/register", {
    data: { email, fullName: "Offline Guest", invitationId: invitation.id, consent: true },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  return invitation.visit_code;
}

test("a guard checks a visitor in and out without a connection", async ({ page, context }) => {
  test.setTimeout(90_000);
  await login(page, "resident");
  const code = await inviteForNow(page.request);
  await context.clearCookies();

  await login(page, "guard");
  await page.goto("/dashboard/guard/verify");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.reload();
  await expect(page.getByText("Offline list updated just now")).toBeVisible();
  await page.waitForFunction((c) => localStorage.getItem("viflow_access_snapshot")?.includes(c), code);

  const verify = async () => {
    await fillStable(page, page.getByPlaceholder("VF-A2B3C"), code);
    await page.getByRole("button", { name: "Verify", exact: true }).click();
  };
  const saved = page.getByRole("region", { name: "Actions saved on this device" });

  await context.setOffline(true);
  await verify();
  await expect(page.getByText("From the signed offline list")).toBeVisible();
  await page.getByRole("button", { name: "Check In" }).click();
  await expect(saved).toContainText("1 action is saved on this device");

  // Nothing is lost when the page is reloaded during the outage.
  await page.reload();
  await expect(saved).toContainText("1 action is saved on this device");
  await verify();
  await page.getByRole("button", { name: "Check Out" }).click();
  await expect(saved).toContainText("2 actions are saved on this device");

  await context.setOffline(false);
  await expect(saved).toHaveCount(0, { timeout: 15_000 });
  await verify();
  await expect(page.getByText("checked out", { exact: true })).toBeVisible();
});

test("an edited offline list is not trusted", async ({ page, context }) => {
  await login(page, "guard");
  await page.goto("/dashboard/guard/verify");
  await expect(page.getByText("Offline list updated just now")).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.reload();
  // Let the page finish its own refresh, which would replace the edited list.
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Offline list updated just now")).toBeVisible();

  await context.setOffline(true);
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("viflow_access_snapshot")!);
    saved.snapshot.codes.push({ ...saved.snapshot.codes[0], id: "x", code: "VF-FAKE1", status: "checked_in" });
    localStorage.setItem("viflow_access_snapshot", JSON.stringify(saved));
  });
  await page.reload();
  await fillStable(page, page.getByPlaceholder("VF-A2B3C"), "VF-FAKE1");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByText("is not genuine")).toBeVisible();
});
