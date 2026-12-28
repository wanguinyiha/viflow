/** Where the guard page keeps its offline snapshot; cleared at logout. */
export const SNAPSHOT_STORAGE_KEY = "viflow_access_snapshot";

export interface SnapshotEntry {
  kind: "visit" | "invitation";
  id: string;
  code: string;
  status: string;
  name: string;
  resident: string | null;
  room: string | null;
  block: string | null;
  /** Unix seconds before which this entry must not be honoured. */
  nbf?: number;
  /** Unix seconds after which this entry must not be honoured. */
  exp: number;
}

export interface AccessSnapshot {
  issued_at: number;
  codes: SnapshotEntry[];
}

export interface SignedSnapshot extends AccessSnapshot {
  sig: string;
}

export type LookupResult =
  | { ok: true; entry: SnapshotEntry; issued_at: number }
  | { ok: false; error: "invalid_snapshot" | "invalid_signature" | "not_found" | "not_started" | "expired" };

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded.padEnd(padded.length + ((4 - (padded.length % 4)) % 4), "="));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function canonicalize(snapshot: AccessSnapshot): string {
  return JSON.stringify({
    issued_at: snapshot.issued_at,
    codes: snapshot.codes.map((c) => ({
      kind: c.kind,
      id: c.id,
      code: c.code,
      status: c.status,
      name: c.name,
      resident: c.resident,
      room: c.room,
      block: c.block,
      // Left out when missing, so snapshots signed before nbf existed still verify.
      nbf: c.nbf,
      exp: c.exp,
    })),
  });
}

async function importPrivateKey(b64url: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("pkcs8", fromBase64Url(b64url), { name: "Ed25519" }, false, [
    "sign",
  ]);
}

async function importPublicKey(b64url: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", fromBase64Url(b64url), { name: "Ed25519" }, false, [
    "verify",
  ]);
}

export async function generateAccessKeyPair(): Promise<{ privateKey: string; publicKey: string }> {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  return {
    privateKey: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))),
    publicKey: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
  };
}

export async function signSnapshot(
  privateKeyB64url: string,
  snapshot: Omit<AccessSnapshot, "issued_at"> & { issued_at?: number }
): Promise<SignedSnapshot> {
  const full: AccessSnapshot = {
    issued_at: snapshot.issued_at ?? Math.floor(Date.now() / 1000),
    codes: snapshot.codes,
  };
  const key = await importPrivateKey(privateKeyB64url);
  const signature = await crypto.subtle.sign(
    "Ed25519",
    key,
    new TextEncoder().encode(canonicalize(full))
  );
  return { ...full, sig: toBase64Url(new Uint8Array(signature)) };
}

export async function verifySnapshot(
  publicKeyB64url: string,
  signed: SignedSnapshot
): Promise<{ ok: true; snapshot: AccessSnapshot } | { ok: false; error: "invalid_snapshot" | "invalid_signature" }> {
  if (
    typeof signed?.issued_at !== "number" ||
    !Array.isArray(signed?.codes) ||
    typeof signed?.sig !== "string"
  ) {
    return { ok: false, error: "invalid_snapshot" };
  }
  try {
    const key = await importPublicKey(publicKeyB64url);
    const valid = await crypto.subtle.verify(
      "Ed25519",
      key,
      fromBase64Url(signed.sig),
      new TextEncoder().encode(canonicalize({ issued_at: signed.issued_at, codes: signed.codes }))
    );
    if (!valid) return { ok: false, error: "invalid_signature" };
    return { ok: true, snapshot: { issued_at: signed.issued_at, codes: signed.codes } };
  } catch {
    return { ok: false, error: "invalid_snapshot" };
  }
}

/** Verify the signature, then resolve a short visit code within the snapshot. */
export async function lookupSnapshot(
  publicKeyB64url: string,
  signed: SignedSnapshot,
  code: string
): Promise<LookupResult> {
  const verified = await verifySnapshot(publicKeyB64url, signed);
  if (!verified.ok) return { ok: false, error: verified.error };

  const wanted = code.trim().toUpperCase();
  const entry = verified.snapshot.codes.find((c) => c.code.trim().toUpperCase() === wanted);
  if (!entry) return { ok: false, error: "not_found" };
  // Someone already inside must still be found, however late it is.
  if (entry.status !== "checked_in") {
    const now = Math.floor(Date.now() / 1000);
    if (entry.nbf !== undefined && entry.nbf > now) return { ok: false, error: "not_started" };
    if (entry.exp <= now) return { ok: false, error: "expired" };
  }
  return { ok: true, entry, issued_at: verified.snapshot.issued_at };
}
