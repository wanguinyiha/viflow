import { expect, test } from "@playwright/test";
import { fillStable } from "./helpers";

test("the form helps a visitor to send a usable photo", async ({ page }) => {
  await page.goto("/register");
  await expect(page.getByRole("list", { name: "How to take a good photo" })).toBeVisible();
  const picture = (css: string) =>
    page.evaluate(async (background) => {
      const canvas = document.createElement("canvas");
      canvas.width = 2400;
      canvas.height = 1800;
      const context = canvas.getContext("2d")!;
      context.fillStyle = background;
      context.fillRect(0, 0, 2400, 1800);
      context.fillStyle = "#222";
      context.font = "120px sans-serif";
      for (let y = 200; y < 1800; y += 160) context.fillText("ID 12345678 AMARA KIMANI", 100, y);
      return canvas.toDataURL("image/png").split(",")[1];
    }, css);
  const send = async (css: string) =>
    page.getByLabel("Photo of your ID").setInputFiles({
      name: "id.png", mimeType: "image/png", buffer: Buffer.from(await picture(css), "base64"),
    });

  await send("#111");
  await expect(page.getByText("This photo looks too dark")).toBeVisible();
  await send("#9ab");
  await expect(page.getByText("The photo looks good.")).toBeVisible();
  const size = await page.getByAltText("Your photo of your id").evaluate((img: HTMLImageElement) => [
    img.naturalWidth, img.naturalHeight,
  ]);
  expect(size).toEqual([1600, 1200]);

  await page.getByLabel("Photo of your ID").setInputFiles({
    name: "id.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no picture"),
  });
  await expect(page.getByText("This file is not a photo we can read")).toBeVisible();
});

test("a visitor updates their own details from the dashboard", async ({ page }) => {
  await page.goto("/login");
  await fillStable(page, page.getByLabel("Email"), "visitor@viflow.com");
  await fillStable(page, page.getByLabel("Password"), "visitor123");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/visitor");
  await page.getByRole("link", { name: "Edit profile" }).click();

  await expect(page.getByText("Update your details")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue("visitor@viflow.com");
  await expect(page.getByLabel("Email")).not.toBeEditable();
  await fillStable(page, page.getByLabel("Registration Number"), "KDZ 999Z");
  await fillStable(page, page.getByLabel("Phone"), "+254 700 555444");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL("**/dashboard/visitor");
  await expect(page.getByText("KDZ 999Z")).toBeVisible();
});
