import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));

beforeEach(() => {
  vi.resetModules();
  sendMail.mockReset().mockResolvedValue({});
  vi.stubEnv("SMTP_HOST", "smtp.test");
  vi.stubEnv("SMTP_USER", "user@test.local");
  vi.stubEnv("SMTP_PASSWORD", "test");
});
afterEach(() => vi.unstubAllEnvs());

it("shows names in invitation emails as plain text, never as HTML", async () => {
  const { sendInvitationEmail } = await import("@/lib/email");
  await sendInvitationEmail({
    visitorEmail: "visitor@test.local",
    visitorName: '<img src="x">',
    residentName: "O'Neil <a href=//evil.test>Click</a>",
    roomNumber: "12<b>",
    block: "A&B",
    visitStart: "2030-01-01",
    visitEnd: "2030-01-02",
    invitationId: "11111111-1111-4111-8111-111111111111",
  });

  const { html } = sendMail.mock.calls[0][0] as { html: string };
  expect(html).not.toMatch(/<img|<a href=\/\/evil|12<b>/);
  expect(html).toContain("&lt;img src=&quot;x&quot;&gt;");
  expect(html).toContain("O&#39;Neil");
  expect(html).toContain("A&amp;B");
});
