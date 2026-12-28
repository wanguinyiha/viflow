import { test, expect, type Page } from "@playwright/test";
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

test.describe("guard visitor verification", () => {
  test("guard receives a not-found response for an unknown visit code", async ({ page }) => {
    await login(page, "guard@viflow.com", "guard123");
    await page.goto("/dashboard/guard/verify");

    await fillStable(page, page.getByPlaceholder("VF-A2B3C"), "VF-QQQQQ");
    await page.getByRole("button", { name: "Verify" }).click();

    await expect(page.getByText("No visit found with that code.")).toBeVisible();
  });

  test("guard verifies a visit code offline from the signed snapshot", async ({ page, context }) => {
    await login(page, "guard@viflow.com", "guard123");
    await page.goto("/dashboard/guard/verify");

    await page.waitForFunction(
      () => !!window.localStorage.getItem("viflow_access_snapshot"),
      undefined,
      { timeout: 20000 }
    );

    const code = await page.evaluate(() => {
      const raw = window.localStorage.getItem("viflow_access_snapshot");
      if (!raw) return null;
      const blob = JSON.parse(raw) as { snapshot: { codes: Array<{ code: string }> } };
      return blob.snapshot.codes[0]?.code ?? null;
    });
    test.skip(!code, "snapshot is empty — seed the demo data first");

    await context.setOffline(true);
    await fillStable(page, page.getByPlaceholder("VF-A2B3C"), code!);
    await page.getByRole("button", { name: "Verify" }).click();

    await expect(page.getByText("From the signed offline list")).toBeVisible();
    await expect(page.getByText("Offline", { exact: true })).toBeVisible();

    await context.setOffline(false);
  });
});
