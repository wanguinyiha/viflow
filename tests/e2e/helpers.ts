import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Fill a React-controlled input and assert the value sticks. A fill that
 * lands before hydration is overwritten by the controlled input.
 */
export async function fillStable(page: Page, locator: Locator | string, value: string) {
  const loc = typeof locator === "string" ? page.locator(locator) : locator;
  for (let i = 0; i < 10; i++) {
    if ((await loc.inputValue()) === value) {
      break;
    }
    await loc.fill(value);
    await page.waitForTimeout(100);
  }
  await expect(loc).toHaveValue(value);
}
