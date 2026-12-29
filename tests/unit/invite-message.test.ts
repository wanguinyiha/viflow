import { describe, expect, it } from "vitest";
import { inviteMessage, whatsAppLink } from "@/lib/invite-message";

const invitation = {
  id: "abc",
  visit_code: "VF-A2B3C",
  // Already the next day in Kenya.
  visit_start: "2030-12-24T21:30:00.000Z",
  visitor_name: "Amara Kimani",
};

describe("the message to a visitor", () => {
  it("has the date in Kenya, the link and the code", () => {
    expect(inviteMessage(invitation, "https://viflow.test")).toBe(
      "Hi Amara, you are invited to visit me on 25 Dec 2030.\n" +
        "1. Register before you come: https://viflow.test/invite/abc\n" +
        "2. Show this code to the guard: VF-A2B3C"
    );
    expect(inviteMessage({ ...invitation, visitor_name: " " }, "")).toMatch(/^Hi, you/);
  });

  it("survives the trip through a WhatsApp link", () => {
    const message = "Tom & Jerry + 100%\nline #2";
    expect(new URL(whatsAppLink(message)).searchParams.get("text")).toBe(message);
  });
});
