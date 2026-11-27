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

const { insertMock } = vi.hoisted(() => ({
  insertMock: vi.fn().mockResolvedValue({ error: null }),
}));

vi.mock("@/lib/supabaseServer", () => ({
  getSupabaseAdmin: () => ({ from: () => ({ insert: insertMock }) }),
}));

beforeEach(() => insertMock.mockClear());

describe("notification builders", () => {
  it("invitationAccepted notifies the resident about their invitation", async () => {
    await invitationAccepted({
      residentId: "r1",
      visitorName: "Jane Doe",
      invitationId: "inv9",
    });
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "r1",
        title: "Invitation Accepted",
        message: "Jane Doe has accepted your invitation and registered.",
        kind: "notification",
        entity_type: "invitation",
        entity_id: "inv9",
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
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "r1",
        title: "Visitor Checked In",
        kind: "notification",
        entity_type: "visit",
        entity_id: "v1",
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
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Visitor Denied",
        kind: "alert",
        entity_type: "visit",
        entity_id: "v1",
        message: expect.stringContaining("denied entry"),
      })
    );
  });

  it("invalidAccessCode embeds the code and has no entity", async () => {
    await invalidAccessCode({ guardUserId: "g1", code: "VF-ABC23" });
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "g1",
        title: "Invalid Access Code",
        kind: "alert",
        entity_type: null,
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
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("roomChanged message contains both old and new room", async () => {
    await roomChanged({
      adminUserId: "a1",
      residentName: "Ben Kiprop",
      oldRoom: "A-01",
      newRoom: "A-02",
      residentId: "p1",
    });
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "a1",
        title: "Room Assignment Changed",
        kind: "notification",
        entity_type: "profile",
        entity_id: "p1",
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
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "g1",
        title: "Max Active Visitors",
        kind: "alert",
        entity_type: "room",
        message: expect.stringContaining("maximum of 4 active visitors"),
        link: "/dashboard/guard/verify",
      })
    );
  });
});
