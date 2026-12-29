import { expect, test } from "@playwright/test";
import { fillStable } from "./helpers";

for (const role of ["resident", "guard"]) {
  test(`a ${role} can change their phone number`, async ({ page }) => {
    await page.goto("/login");
    await fillStable(page, "#email", `${role}@viflow.com`);
    await fillStable(page, "#password", `${role}123`);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL(`**/dashboard/${role}`);

    // Also when the page is opened directly, with the account already known.
    await page.goto(`/dashboard/${role}/profile`);
    await expect(page.getByLabel("Full Name")).not.toHaveValue("");
    await fillStable(page, page.getByLabel("Phone"), "+254 711 000111");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Profile updated.")).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("Phone")).toHaveValue("+254 711 000111");
  });
}

test("the login page says when an account had too many wrong passwords", async ({ page }) => {
  await page.route("**/api/auth/callback/credentials**", (route) =>
    route.fulfill({
      status: 401,
      json: { url: "http://localhost:3000/login?error=CredentialsSignin&code=too_many" },
    })
  );
  await page.goto("/login");
  await fillStable(page, "#email", "resident@viflow.com");
  await fillStable(page, "#password", "wrong");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("Too many wrong passwords")).toBeVisible();

  // The limit per address answers in a form the login library cannot read.
  await page.unroute("**/api/auth/callback/credentials**");
  await page.route("**/api/auth/callback/credentials**", (route) =>
    route.fulfill({ status: 429, json: { error: "Too many requests" } })
  );
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("Wait a few minutes")).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in" })).toBeEnabled();
});
