import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  invitationAccepted,
  visitorCheckedIn,
  visitorDenied,
  invalidAccessCode,
  invitationCancelled,
  roomChanged,
  maxActiveVisitorsReached,
} from "@/lib/notifications";

const { valuesMock } = vi.hoisted(() => ({
  valuesMock: vi.fn(() => Promise.resolve([])),
}));

vi.mock("@/lib/db", () => ({
  db: { insert: () => ({ values: valuesMock }) },
}));

beforeEach(() => valuesMock.mockClear());

describe("notification builders", () => {
  it("invitationAccepted notifies the resident about their invitation", async () => {
    await invitationAccepted({
      residentId: "r1",
      visitorName: "Jane Doe",
      invitationId: "inv9",
    });
    expect(valuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "r1",
        title: "Invitation Accepted",
        message: "Jane Doe has accepted your invitation and registered.",
        type: "general",
        kind: "notification",
        entityType: "invitation",
        entityId: "inv9",
        link: "/dashboard/resident/invitations/inv9",
      })
    );
  });

  it("visitorCheckedIn links to the active visits page", async () => {
    await visitorCheckedIn({
      residentId: "r1",
      visitorName: "Sam Otieno",
      visitId: "v1",
    });
    expect(valuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "r1",
        title: "Visitor Checked In",
        type: "general",
        kind: "notification",
        entityType: "visit",
        entityId: "v1",
        link: "/dashboard/resident/active",
        message: expect.stringContaining("Sam Otieno has been checked in"),
      })
    );
  });

  it("visitorDenied uses the alert kind, not notification", async () => {
    await visitorDenied({
      residentId: "r1",
      visitorName: "Sam Otieno",
      visitId: "v1",
    });
    expect(valuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "r1",
        title: "Visitor Denied",
        type: "general",
        kind: "alert",
        entityType: "visit",
        entityId: "v1",
        message: expect.stringContaining("denied entry"),
      })
    );
  });

  it("invalidAccessCode embeds the code and has no entity", async () => {
    await invalidAccessCode({ guardUserId: "g1", code: "VF-ABC23" });
    expect(valuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "g1",
        title: "Invalid Access Code",
        type: "general",
        kind: "alert",
        entityType: null,
        entityId: null,
        message: expect.stringContaining("VF-ABC23"),
        link: "/dashboard/guard/verify",
      })
    );
  });

  it("invitationCancelled does nothing for account-less visitors", async () => {
    const result = await invitationCancelled({
      visitorUserId: null,
      residentName: "Ann Wanjiku",
      invitationId: "i1",
    });
    expect(result).toEqual({ error: null });
    expect(valuesMock).not.toHaveBeenCalled();
  });

  it("roomChanged message contains both old and new room", async () => {
    await roomChanged({
      adminUserId: "a1",
      residentName: "Ben Kiprop",
      oldRoom: "A-01",
      newRoom: "A-02",
      residentId: "p1",
    });
    expect(valuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "a1",
        title: "Room Assignment Changed",
        type: "general",
        kind: "notification",
        entityType: "profile",
        entityId: "p1",
        message: expect.stringMatching(/A-01.*A-02/),
        link: "/dashboard/admin/residents",
      })
    );
  });

  it("maxActiveVisitorsReached warns with the limit", async () => {
    await maxActiveVisitorsReached({
      guardUserId: "g1",
      residentName: "Ben Kiprop",
      roomLabel: "A-04",
    });
    expect(valuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "g1",
        title: "Max Active Visitors",
        type: "general",
        kind: "alert",
        entityType: "room",
        entityId: null,
        message: expect.stringContaining("maximum of 4 active visitors"),
        link: "/dashboard/guard/verify",
      })
    );
  });
});
