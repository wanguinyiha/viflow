// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  generateAccessKeyPair,
  signSnapshot,
  verifySnapshot,
  lookupSnapshot,
  type SnapshotEntry,
} from "@/lib/access-code";

function entry(over: Partial<SnapshotEntry> = {}): SnapshotEntry {
  return {
    kind: "visit",
    id: "visit-1",
    code: "VF-TEST1",
    status: "authorized",
    name: "Vis Test",
    resident: "Res Test",
    room: "A-101",
    block: "A",
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...over,
  };
}

describe("access-code snapshots (Ed25519)", () => {
  it("signs and verifies a snapshot round-trip", async () => {
    const keys = await generateAccessKeyPair();
    const signed = await signSnapshot(keys.privateKey, { codes: [entry()] });

    expect(signed.sig).toBeTypeOf("string");
    expect(signed.codes).toHaveLength(1);

    const verified = await verifySnapshot(keys.publicKey, signed);
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.snapshot.codes[0].code).toBe("VF-TEST1");
      expect(verified.snapshot.issued_at).toBeGreaterThan(0);
    }
  });

  it("rejects a tampered code", async () => {
    const keys = await generateAccessKeyPair();
    const signed = await signSnapshot(keys.privateKey, { codes: [entry()] });
    signed.codes[0].code = "VF-EVIL1";

    const verified = await verifySnapshot(keys.publicKey, signed);
    expect(verified).toEqual({ ok: false, error: "invalid_signature" });
  });

  it("rejects a tampered signature", async () => {
    const keys = await generateAccessKeyPair();
    const signed = await signSnapshot(keys.privateKey, { codes: [entry()] });
    // Always a different first character, so this can never equal the real one.
    signed.sig = (signed.sig[0] === "A" ? "B" : "A") + signed.sig.slice(1);

    const verified = await verifySnapshot(keys.publicKey, signed);
    expect(verified.ok).toBe(false);
  });

  it("rejects a signature made with a different key", async () => {
    const author = await generateAccessKeyPair();
    const other = await generateAccessKeyPair();
    const signed = await signSnapshot(author.privateKey, { codes: [entry()] });

    const verified = await verifySnapshot(other.publicKey, signed);
    expect(verified).toEqual({ ok: false, error: "invalid_signature" });
  });

  it("rejects malformed snapshots", async () => {
    const keys = await generateAccessKeyPair();
    const verified = await verifySnapshot(keys.publicKey, {} as never);
    expect(verified).toEqual({ ok: false, error: "invalid_snapshot" });
  });

  it("finds a code case-insensitively", async () => {
    const keys = await generateAccessKeyPair();
    const signed = await signSnapshot(keys.privateKey, { codes: [entry()] });

    const lookup = await lookupSnapshot(keys.publicKey, signed, "  vf-test1 ");
    expect(lookup.ok).toBe(true);
    if (lookup.ok) expect(lookup.entry.id).toBe("visit-1");
  });

  it("returns not_found for an unknown code", async () => {
    const keys = await generateAccessKeyPair();
    const signed = await signSnapshot(keys.privateKey, { codes: [entry()] });

    const lookup = await lookupSnapshot(keys.publicKey, signed, "VF-NOPE1");
    expect(lookup).toEqual({ ok: false, error: "not_found" });
  });

  it("returns expired for a past-expiry entry", async () => {
    const keys = await generateAccessKeyPair();
    const signed = await signSnapshot(keys.privateKey, {
      codes: [entry({ exp: Math.floor(Date.now() / 1000) - 10 })],
    });

    const lookup = await lookupSnapshot(keys.publicKey, signed, "VF-TEST1");
    expect(lookup).toEqual({ ok: false, error: "expired" });
  });

  it("returns not_started before the entry opens, and signs that time", async () => {
    const keys = await generateAccessKeyPair();
    const nbf = Math.floor(Date.now() / 1000) + 600;
    const signed = await signSnapshot(keys.privateKey, { codes: [entry({ nbf })] });

    expect(await lookupSnapshot(keys.publicKey, signed, "VF-TEST1")).toEqual({
      ok: false,
      error: "not_started",
    });

    signed.codes[0].nbf = 0;
    expect(await lookupSnapshot(keys.publicKey, signed, "VF-TEST1")).toEqual({
      ok: false,
      error: "invalid_signature",
    });
  });

  it("still finds a visitor who is inside after the end time", async () => {
    const keys = await generateAccessKeyPair();
    const signed = await signSnapshot(keys.privateKey, {
      codes: [entry({ status: "checked_in", exp: Math.floor(Date.now() / 1000) - 10 })],
    });
    expect((await lookupSnapshot(keys.publicKey, signed, "VF-TEST1")).ok).toBe(true);
  });

  it("lets nobody in on a list older than a day, but still finds who is inside", async () => {
    const keys = await generateAccessKeyPair();
    const hoursAgo = (hours: number) => Math.floor(Date.now() / 1000) - hours * 3600;
    const codes = [entry(), entry({ id: "visit-2", code: "VF-IN", status: "checked_in" })];
    const old = await signSnapshot(keys.privateKey, { issued_at: hoursAgo(25), codes });
    expect(await lookupSnapshot(keys.publicKey, old, "VF-TEST1")).toEqual({ ok: false, error: "too_old" });
    expect((await lookupSnapshot(keys.publicKey, old, "VF-IN")).ok).toBe(true);

    const recent = await signSnapshot(keys.privateKey, { issued_at: hoursAgo(23), codes });
    expect((await lookupSnapshot(keys.publicKey, recent, "VF-TEST1")).ok).toBe(true);
  });

  it("notices a device clock set back to make old codes valid", async () => {
    const keys = await generateAccessKeyPair();
    const issued_at = Math.floor(Date.now() / 1000) + 3600;
    const signed = await signSnapshot(keys.privateKey, { issued_at, codes: [entry()] });
    expect(await lookupSnapshot(keys.publicKey, signed, "VF-TEST1")).toEqual({
      ok: false,
      error: "wrong_clock",
    });
  });

  it("applies what was done on this device since", async () => {
    const keys = await generateAccessKeyPair();
    const signed = await signSnapshot(keys.privateKey, {
      codes: [entry({ exp: Math.floor(Date.now() / 1000) - 10 })],
    });
    const changes = new Map([["visit-1", "checked_in"]]);
    const lookup = await lookupSnapshot(keys.publicKey, signed, "VF-TEST1", changes);
    expect(lookup.ok && lookup.entry.status).toBe("checked_in");
  });

  it("propagates an invalid signature through lookup", async () => {
    const author = await generateAccessKeyPair();
    const other = await generateAccessKeyPair();
    const signed = await signSnapshot(author.privateKey, { codes: [entry()] });

    const lookup = await lookupSnapshot(other.publicKey, signed, "VF-TEST1");
    expect(lookup).toEqual({ ok: false, error: "invalid_signature" });
  });
});
