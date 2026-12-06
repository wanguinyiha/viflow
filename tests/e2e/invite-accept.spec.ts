import { test, expect, type Page } from "@playwright/test";
import { fillStable } from "./helpers";

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/dashboard/**");
}

test.describe("visitor invitation acceptance", () => {
  test("visitor registers through an invitation link and lands on the pass page", async ({ page, context }) => {
    // Create a dedicated invitation so this spec has no cross-spec dependency.
    await login(page, "resident@viflow.com", "resident123");

    // Close visits left over from earlier runs of this spec so the resident
    // stays under the 4-active-visits limit.
    const activeResponse = await page.request.get("/api/resident/data?type=active");
    const { data: active } = (await activeResponse.json()) as {
      data: Array<{ id: string; visitor: { full_name: string | null } | null }>;
    };
    for (const visit of active) {
      if (visit.visitor?.full_name === "E2E Invitee") {
        await page.request.post("/api/resident/crud", {
          data: { action: "cancel_visit", visitId: visit.id },
        });
      }
    }

    const roomResponse = await page.request.get("/api/resident/data?type=room");
    const { room_id: roomId } = (await roomResponse.json()) as { room_id: string | null };
    expect(roomId).toBeTruthy();

    const inviteResponse = await page.request.post("/api/resident/crud", {
      data: {
        action: "create_invitation",
        visitorEmail: "e2e-visitor-accept@example.com",
        visitorName: "E2E Invitee",
        roomId,
        visitStart: "2030-12-25T10:00",
        reason: "e2e acceptance test",
      },
    });
    expect(inviteResponse.status()).toBe(201);
    const { invitation } = (await inviteResponse.json()) as { invitation: { id: string } };

    // Drop the resident session so /login renders the form instead of bouncing.
    await context.clearCookies();

    await login(page, "visitor@viflow.com", "visitor123");
    await page.goto(`/register?invitation=${invitation.id}`);

    await fillStable(page, "#fullName", "E2E Visitor Accept");
    await fillStable(page, "#email", "e2e-visitor-accept@example.com");
    await fillStable(page, "#phone", "+254700000002");
    await fillStable(page, "#idNumber", "87654322");
    await fillStable(page, "#plate", "N/A");

    await page.getByRole("button", { name: "Complete Registration" }).click();

    await expect(page).toHaveURL(new RegExp(`/pass/${invitation.id}`), { timeout: 30000 });
  });
});
