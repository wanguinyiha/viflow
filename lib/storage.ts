import { access, constants, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Local-disk storage for uploaded documents. Every path the app hands out is
 * served through /api/uploads/* (authenticated), never from a public folder.
 */
const UPLOADS_ROOT = path.join(process.cwd(), "uploads");

const KINDS = new Set(["id-documents", "visitor-photos"]);

/** Reads the real type from the first bytes; the browser's label can be faked. */
function detectImageExtension(bytes: Buffer): string | null {
  const startsWith = (signature: number[], offset = 0) =>
    signature.every((byte, i) => bytes[offset + i] === byte);

  if (startsWith([0xff, 0xd8, 0xff])) return ".jpg";
  if (startsWith([0x89, 0x50, 0x4e, 0x47])) return ".png";
  // "RIFF" <size> "WEBP"
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) {
    return ".webp";
  }
  return null;
}

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export class UploadError extends Error {}

export async function saveUpload(
  file: File,
  kind: string
): Promise<{ url: string; fileName: string }> {
  if (!KINDS.has(kind)) throw new UploadError("Unsupported upload kind");
  if (file.size === 0) throw new UploadError("The file is empty");
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new UploadError("File must be 5 MB or smaller");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const ext = detectImageExtension(bytes);
  if (!ext) throw new UploadError("Only JPEG, PNG and WebP images are allowed");

  const fileName = `${crypto.randomUUID()}${ext}`;
  const dir = path.join(UPLOADS_ROOT, kind);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, fileName), bytes);

  return { url: `/api/uploads/${kind}/${fileName}`, fileName };
}

export async function readUpload(
  kind: string,
  fileName: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!KINDS.has(kind)) return null;
  // UUID + known extension only — blocks traversal before touching the fs.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/.test(fileName)) {
    return null;
  }

  try {
    const buffer = await readFile(path.join(UPLOADS_ROOT, kind, fileName));
    const contentType = fileName.endsWith(".png")
      ? "image/png"
      : fileName.endsWith(".webp")
        ? "image/webp"
        : "image/jpeg";
    return { buffer, contentType };
  } catch {
    return null;
  }
}

/** Deletes a file and throws when it is still there afterwards. */
export async function removeUpload(kind: string, fileName: string): Promise<void> {
  if (!KINDS.has(kind) || !/^[0-9a-f-]+\.(jpg|png|webp)$/.test(fileName)) {
    throw new UploadError("Not an uploaded file");
  }
  await rm(path.join(UPLOADS_ROOT, kind, fileName), { force: true });
}

/** Tidies up after a request, which must not fail because of it. */
export async function deleteUpload(kind: string, fileName: string): Promise<void> {
  try {
    await removeUpload(kind, fileName);
  } catch (error) {
    console.error("An uploaded file could not be deleted:", error);
  }
}

/** Says at start-up when photos cannot be saved, such as on a disk of another user. */
export async function checkUploadFolder(): Promise<boolean> {
  try {
    await mkdir(UPLOADS_ROOT, { recursive: true });
    await access(UPLOADS_ROOT, constants.W_OK);
    return true;
  } catch {
    console.error(`[config] Photos cannot be saved: ${UPLOADS_ROOT} is not writable.`);
    return false;
  }
}
