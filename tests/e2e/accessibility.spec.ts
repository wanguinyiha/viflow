import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

/**
 * Automatic accessibility checks (WCAG 2 A and AA) of every page. They find
 * missing labels and poor contrast, not everything a screen reader user meets.
 */
const PUBLIC = [
  "/", "/about", "/how-it-works", "/help", "/guest", "/privacy", "/terms", "/login", "/signup",
  "/forgot-password", "/register", "/offline", "/forbidden",
];

const PAGES: Record<string, string[]> = {
  resident: [
    "", "/invitations/new", "/visitors", "/favourites", "/invitations", "/active", "/history",
    "/profile", "/settings",
  ],
  guard: ["", "/verify", "/deliveries", "/active", "/log", "/activity", "/profile", "/settings"],
  admin: [
    "", "/users", "/residents", "/visitors", "/guards", "/rooms", "/invitations", "/visits",
    "/verifications", "/vehicles", "/roll-call", "/watchlist", "/deliveries", "/activity", "/audit",
    "/reports", "/settings",
  ],
  visitor: [""],
};

async function problems(page: Page, path: string) {
  await page.goto(path);
  // Contrast can only be judged once the data is there and nothing moves.
  await page.waitForLoadState("networkidle");
  await expect(page.locator("div.animate-pulse"), path).toHaveCount(0);

  const found: string[] = [];
  for (const theme of ["light", "dark"]) {
    await page.evaluate((name) => {
      document.documentElement.classList.toggle("dark", name === "dark");
    }, theme);
    const { violations } = await new AxeBuilder({ page })
      // There are no frames, so the second browser tab this needs is a waste.
      .setLegacyMode()
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    for (const { id, help, nodes } of violations) {
      for (const node of nodes) {
        const reason = node.any[0]?.message ?? help;
        found.push(`${path} (${theme}): ${id} at ${node.target.join(" ")}: ${reason}`);
      }
    }
  }
  return found;
}

test.describe("accessibility", () => {
  test.use({ reducedMotion: "reduce" });

  test("public pages", async ({ page }) => {
    test.setTimeout(120_000);
    const found = [];
    for (const path of PUBLIC) found.push(...(await problems(page, path)));
    expect(found).toEqual([]);
  });

  for (const [role, paths] of Object.entries(PAGES)) {
    test(`${role} pages`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.goto("/login");
      await fillStable(page, "#email", `${role}@viflow.com`);
      await fillStable(page, "#password", `${role}123`);
      await page.getByRole("button", { name: "Log in" }).click();
      await page.waitForURL(`**/dashboard/${role}`);
      const found = [];
      for (const path of paths) found.push(...(await problems(page, `/dashboard/${role}${path}`)));
      expect(found).toEqual([]);
    });
  }
});
