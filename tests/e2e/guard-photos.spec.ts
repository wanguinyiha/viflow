import { expect, test, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

async function login(page: Page, role: "resident" | "guard") {
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), `${role}@viflow.com`);
  await fillStable(page, page.getByLabel("Password"), `${role}123`);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test("a guard sees and enlarges the photo a visitor sent", async ({ page, context }) => {
  await login(page, "resident");
  const { room_id: roomId } = await (await page.request.get("/api/resident/data?type=room")).json();
  const invited = await page.request.post("/api/resident/crud", {
    data: {
      action: "create_invitation",
      visitorEmail: `photo-${Date.now()}@example.com`,
      visitorName: "Photo Guest",
      roomId,
      visitStart: new Date().toISOString(),
    },
  });
  expect(invited.status(), await invited.text()).toBe(201);
  const { invitation } = await invited.json();
  await context.clearCookies();

  // The visitor adds a photo of their face; any real picture will do here.
  await page.goto(`/register?invitation=${invitation.id}`);
  await fillStable(page, page.getByLabel("Phone"), "+254 700 111222");
  await fillStable(page, page.getByLabel("ID Number"), "12345678");
  await fillStable(page, page.getByLabel("Registration Number"), "N/A");
  await page.getByLabel("Photo of your face").setInputFiles({
    name: "selfie.png",
    mimeType: "image/png",
    buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 300 } }),
  });
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Complete Registration" }).click();
  await page.waitForURL("**/pass/**");

  await login(page, "guard");
  await page.goto("/dashboard/guard/verify");
  await fillStable(page, page.getByPlaceholder("VF-A2B3C"), invitation.visit_code);
  await page.getByRole("button", { name: "Verify", exact: true }).click();

  const photos = page.getByRole("region", { name: "Photo check" });
  await expect(photos.getByRole("img", { name: "Selfie of Photo Guest" })).toBeVisible();
  await expect(photos).toContainText("There is no ID photo. Ask for the ID card itself.");

  await photos.getByRole("button", { name: "Enlarge Selfie" }).click();
  const large = page.getByRole("dialog").getByRole("img", { name: "Selfie of Photo Guest" });
  const before = (await large.boundingBox())!.width;
  await page.getByRole("button", { name: "Zoom in" }).click();
  expect((await large.boundingBox())!.width).toBeGreaterThan(before * 2);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  // Turned away, so that this visit does not use up one of the resident's places.
  await page.getByRole("button", { name: "Deny" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Deny" }).click();
  await expect(page.getByText("Last action: denied")).toBeVisible();
});
