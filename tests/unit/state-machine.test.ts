import { describe, it, expect } from "vitest";
import {
  INVITATION_ENTRY_STATES,
  INVITATION_TRANSITIONS,
  VISIT_TRANSITIONS,
  checkInvitationEntry,
  checkInvitationTransition,
  checkVisitTransition,
} from "@/lib/state-machine";

describe("visit state machine", () => {
  it("covers every visit status with terminal states empty", () => {
    expect(Object.keys(VISIT_TRANSITIONS).sort()).toEqual(
      ["authorized", "checked_in", "checked_out", "cancelled", "denied", "expired", "pending"].sort()
    );
    expect(VISIT_TRANSITIONS.checked_out).toEqual([]);
    expect(VISIT_TRANSITIONS.cancelled).toEqual([]);
    expect(VISIT_TRANSITIONS.expired).toEqual([]);
    expect(VISIT_TRANSITIONS.denied).toEqual([]);
  });

  it("allows the happy-path lifecycle", () => {
    expect(checkVisitTransition("pending", "authorized")).toBeNull();
    expect(checkVisitTransition("authorized", "checked_in")).toBeNull();
    expect(checkVisitTransition("checked_in", "checked_out")).toBeNull();
    expect(checkVisitTransition("pending", "checked_in")).toBeNull();
  });

  it("allows denial and cancellation before check-out", () => {
    expect(checkVisitTransition("pending", "denied")).toBeNull();
    expect(checkVisitTransition("authorized", "denied")).toBeNull();
    expect(checkVisitTransition("authorized", "cancelled")).toBeNull();
    expect(checkVisitTransition("checked_in", "denied")).toBeNull();
    expect(checkVisitTransition("pending", "expired")).toBeNull();
  });

  it("rejects movement out of terminal states", () => {
    expect(checkVisitTransition("checked_out", "checked_in")).toContain(
      'Cannot transition from "checked_out" to "checked_in"'
    );
    expect(checkVisitTransition("denied", "checked_in")).not.toBeNull();
    expect(checkVisitTransition("cancelled", "authorized")).not.toBeNull();
    expect(checkVisitTransition("expired", "checked_out")).not.toBeNull();
  });

  it("rejects self-transitions and backwards movement", () => {
    expect(checkVisitTransition("checked_in", "checked_in")).not.toBeNull();
    expect(checkVisitTransition("checked_out", "checked_out")).not.toBeNull();
    expect(checkVisitTransition("checked_out", "authorized")).not.toBeNull();
    expect(checkVisitTransition("checked_in", "authorized")).not.toBeNull();
  });

  it("fails closed on an unknown status", () => {
    expect(checkVisitTransition("teleported", "checked_in")).toContain(
      'Unknown status "teleported"'
    );
  });
});

describe("invitation state machine", () => {
  it("covers every invitation status with terminal states empty", () => {
    expect(Object.keys(INVITATION_TRANSITIONS).sort()).toEqual(
      ["accepted", "cancelled", "declined", "expired", "pending"].sort()
    );
    expect(INVITATION_TRANSITIONS.declined).toEqual([]);
    expect(INVITATION_TRANSITIONS.cancelled).toEqual([]);
    expect(INVITATION_TRANSITIONS.expired).toEqual([]);
  });

  it("allows the visitor-accept and gate-decline paths", () => {
    expect(checkInvitationTransition("pending", "accepted")).toBeNull();
    expect(checkInvitationTransition("pending", "declined")).toBeNull();
    expect(checkInvitationTransition("accepted", "declined")).toBeNull();
    expect(checkInvitationTransition("pending", "cancelled")).toBeNull();
    expect(checkInvitationTransition("accepted", "cancelled")).toBeNull();
    expect(checkInvitationTransition("pending", "expired")).toBeNull();
  });

  it("rejects re-accepting or re-cancelling terminal invitations", () => {
    expect(checkInvitationTransition("cancelled", "accepted")).not.toBeNull();
    expect(checkInvitationTransition("declined", "accepted")).not.toBeNull();
    expect(checkInvitationTransition("expired", "accepted")).not.toBeNull();
    expect(checkInvitationTransition("cancelled", "cancelled")).not.toBeNull();
    expect(checkInvitationTransition("accepted", "pending")).not.toBeNull();
  });

  it("fails closed on an unknown status", () => {
    expect(checkInvitationTransition("mystery", "accepted")).toContain(
      'Unknown status "mystery"'
    );
  });
});

describe("invitation entry states", () => {
  it("admits visitors only on pending or accepted invitations", () => {
    expect(INVITATION_ENTRY_STATES).toEqual(["pending", "accepted"]);
    expect(checkInvitationEntry("pending")).toBeNull();
    expect(checkInvitationEntry("accepted")).toBeNull();
    expect(checkInvitationEntry("cancelled")).toContain('status "cancelled"');
    expect(checkInvitationEntry("declined")).not.toBeNull();
    expect(checkInvitationEntry("expired")).not.toBeNull();
    expect(checkInvitationEntry("mystery")).not.toBeNull();
  });
});
