import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

async function login(page: Page, email: string, password: string) {
  // After a logout the page is already on /login — a second goto races the
  // pending navigation ("interrupted by another navigation").
  if (!page.url().includes("/login")) await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

async function logout(page: Page, context: BrowserContext) {
  try {
    const logoutButton = page.getByRole("button", { name: "Log out" });
    if (!(await logoutButton.isVisible())) {
      // Mobile viewports hide the sidebar behind the menu drawer.
      await page.getByRole("button", { name: "Open menu" }).click();
    }
    await logoutButton.click({ timeout: 5000 });
    await page.waitForURL("**/login", { timeout: 10000 });
    return;
  } catch {
    // The mobile drawer can leave the button out of the viewport; drop the
    // session directly instead.
  }
  await context.clearCookies();
  await page.goto("/login");
}

test.describe("resident invitation creation", () => {
  test("resident creates an invitation and can share it at once", async ({ page, context }) => {
    test.setTimeout(180000);
    await login(page, "admin@viflow.com", "admin123");
    const seedResponse = await page.request.post("/api/seed", { timeout: 180000 });
    expect(seedResponse.status()).toBe(200);
    await logout(page, context);

    await login(page, "resident@viflow.com", "resident123");
    await page.goto("/dashboard/resident/invitations/new");

    await fillStable(page, "#email", "e2e-visitor-9@example.com");
    await fillStable(page, "#name", "E2E Visitor Nine");
    await fillStable(page, "#arrival", "2030-12-25");
    await fillStable(page, "#reason", "E2E test visit");
    await fillStable(page, "#plate", "N/A");
    // Late hydration can reset an earlier field while later ones are being
    // filled — re-check everything right before submitting.
    await fillStable(page, "#email", "e2e-visitor-9@example.com");
    await fillStable(page, "#name", "E2E Visitor Nine");
    await fillStable(page, "#arrival", "2030-12-25");
    await fillStable(page, "#reason", "E2E test visit");
    await fillStable(page, "#plate", "N/A");

    await expect(page.getByRole("complementary", { name: "What your visitor gets" }))
      .toContainText("Hi E2E, you are invited to visit me on 25 Dec 2030.");
    await page.getByRole("button", { name: "Send Invitation" }).click();

    await expect(page.getByRole("heading", { name: "Invitation created" })).toBeVisible({ timeout: 30000 });
    const share = page.getByRole("region", { name: "Send to your visitor" });
    await expect(share).toContainText("Hi E2E, you are invited to visit me on 25 Dec 2030.");
    const link = await share.getByRole("link", { name: "Open WhatsApp" }).getAttribute("href");
    const text = new URL(link!).searchParams.get("text")!;
    expect(text).toMatch(/show this code to the guard: VF-/i);

    // The link in the message opens the invitation, without a login.
    await page.context().clearCookies();
    await page.goto(text.match(/https?:\S+\/invite\/\S+/)![0]);
    await expect(page.getByRole("heading", { name: /^Visit / })).toBeVisible();
    await expect(page.getByText("E2E test visit")).toBeVisible();
  });
});
