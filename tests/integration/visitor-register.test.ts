// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { eq } from "drizzle-orm";

const { extractIdFromImageMock } = vi.hoisted(() => ({
  extractIdFromImageMock: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({
  requireUser: vi.fn().mockResolvedValue({ ok: false }),
}));
vi.mock("@/lib/ocr", () => ({
  extractIdFromImage: extractIdFromImageMock,
}));

import { POST } from "@/app/api/visitor/register/route";
import { db } from "@/lib/db";
import { consents, visitorProfiles } from "@/lib/db/schema";
import { POLICY_VERSION } from "@/lib/policy";
import { deleteUpload, readUpload } from "@/lib/storage";
import { resetDb } from "../helpers/db";

function jsonRequest(body: unknown) {
  return new Request("http://localhost/api/visitor/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function multipartRequest(
  fields: Record<string, string>,
  file?: { name: string; type: string; bytes: number[] }
) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  if (file) {
    form.append(
      "file",
      new File([new Uint8Array(file.bytes)], file.name, { type: file.type })
    );
  }
  return new Request("http://localhost/api/visitor/register", {
    method: "POST",
    body: form,
  });
}

const baseFields = {
  fullName: "OCR Visitor",
  email: "ocr-visitor@test.local",
  phone: "+254711222333",
  idNumber: "12345678",
  vehiclePlate: "N/A",
};

beforeEach(async () => {
  await resetDb();
  extractIdFromImageMock.mockReset();
});

describe("POST /api/visitor/register — consent + ID document", () => {
  it("rejects registration without policy consent", async () => {
    const res = await POST(
      jsonRequest({ ...baseFields, consent: false })
    );
    expect(res.status).toBe(400);

    const rows = await db
      .select()
      .from(visitorProfiles)
      .where(eq(visitorProfiles.email, baseFields.email));
    expect(rows).toHaveLength(0);
  });

  it("records consent for JSON registrations", async () => {
    const res = await POST(jsonRequest({ ...baseFields, consent: true }));
    expect(res.status).toBe(200);

    const [visitor] = await db
      .select()
      .from(visitorProfiles)
      .where(eq(visitorProfiles.email, baseFields.email));
    expect(visitor).toBeTruthy();

    const rows = await db
      .select()
      .from(consents)
      .where(eq(consents.userId, visitor.userId));
    expect(rows).toHaveLength(1);
    expect(rows[0].policyVersion).toBe(POLICY_VERSION);
  });

  it("stores an ID photo and the OCR extraction in one multipart request", async () => {
    extractIdFromImageMock.mockResolvedValue({
      extractedIdNumber: "12345678",
      aiConfidenceScore: 91.5,
      aiFlags: [],
    });

    const res = await POST(
      multipartRequest(
        { ...baseFields, consent: "true" },
        { name: "id.png", type: "image/png", bytes: [137, 80, 78, 71, 13, 10, 26, 10] }
      )
    );
    expect(res.status).toBe(200);

    const [visitor] = await db
      .select()
      .from(visitorProfiles)
      .where(eq(visitorProfiles.email, baseFields.email));
    expect(visitor.idDocumentUrl).toMatch(
      /^\/api\/uploads\/id-documents\/.+\.png$/
    );
    expect(visitor.extractedIdNumber).toBe("12345678");
    // numeric(5,2) normalizes to two decimal places
    expect(visitor.aiConfidenceScore).toBe("91.50");
    expect(visitor.aiFlags).toEqual([]);

    // OCR was given the declared number so it can flag mismatches
    expect(extractIdFromImageMock).toHaveBeenCalledWith(expect.any(Uint8Array), {
      declaredIdNumber: "12345678",
    });

    // The file is readable through the storage layer, then cleaned up
    const fileName = visitor.idDocumentUrl!.split("/").pop()!;
    const stored = await readUpload("id-documents", fileName);
    expect(stored).not.toBeNull();
    expect(stored!.contentType).toBe("image/png");
    await deleteUpload("id-documents", fileName);
  });

  it("still registers when OCR fails, flagging the row", async () => {
    extractIdFromImageMock.mockRejectedValue(new Error("engine exploded"));

    const res = await POST(
      multipartRequest(
        { ...baseFields, consent: "true" },
        { name: "id.png", type: "image/png", bytes: [137, 80, 78, 71] }
      )
    );
    expect(res.status).toBe(200);

    const [visitor] = await db
      .select()
      .from(visitorProfiles)
      .where(eq(visitorProfiles.email, baseFields.email));
    expect(visitor.idDocumentUrl).toBeTruthy();
    expect(visitor.extractedIdNumber).toBeNull();
    expect(visitor.aiFlags).toEqual(["ocr_failed"]);

    const fileName = visitor.idDocumentUrl!.split("/").pop()!;
    await deleteUpload("id-documents", fileName);
  });

  it("rejects unsupported file types", async () => {
    const res = await POST(
      multipartRequest(
        { ...baseFields, consent: "true" },
        { name: "id.gif", type: "image/gif", bytes: [71, 73, 70] }
      )
    );
    expect(res.status).toBe(400);

    const rows = await db
      .select()
      .from(visitorProfiles)
      .where(eq(visitorProfiles.email, baseFields.email));
    expect(rows).toHaveLength(0);
  });
});
