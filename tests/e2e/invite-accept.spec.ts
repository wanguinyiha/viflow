import { test, expect, type Page } from "@playwright/test";

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test.describe("visitor invitation acceptance", () => {
  test("visitor registers through an invitation link and lands on the pass page", async ({ page }) => {
    await login(page, "admin@viflow.com", "admin123");
    await page.goto("/dashboard/admin/rooms");

    const invitationsResponse = await page.request.get("/api/admin/data?type=invitations");
    const invitationsBody = (await invitationsResponse.json()) as {
      invitations?: Array<{ id: string; visitor_email?: string | null }>;
    };
    const invitation = (invitationsBody.invitations ?? []).find(
      (inv) => inv.visitor_email && inv.visitor_email.startsWith("e2e-visitor")
    );

    if (!invitation) {
      throw new Error("No e2e invitation found to accept");
    }

    await login(page, "visitor@viflow.com", "visitor123");
    await page.goto(`/register?invitation=${invitation.id}`);

    await page.locator("#fullName").fill("E2E Visitor Accept");
    await page.locator("#email").fill("e2e-visitor-accept@example.com");
    await page.locator("#phone").fill("+254700000002");
    await page.locator("#idNumber").fill("87654322");
    await page.locator("#plate").fill("N/A");

    await page.getByRole("button", { name: "Complete Registration" }).click();

    await expect(page).toHaveURL(new RegExp(`/pass/${invitation.id}`));
  });
});
