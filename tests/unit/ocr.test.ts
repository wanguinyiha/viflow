// @vitest-environment node
import { describe, it, expect } from "vitest";
import { buildOcrResult, normalizeId, parseIdCandidates } from "@/lib/ocr";

describe("parseIdCandidates", () => {
  it("finds digit runs and passport-style references", () => {
    const text = "REPUBLIC OF KENYA\nID NO 12345678\nPASS A1234567";
    const candidates = parseIdCandidates(text);
    expect(candidates).toContain("12345678");
    expect(candidates).toContain("A1234567");
  });

  it("returns unique candidates in text order", () => {
    expect(parseIdCandidates("12345678 and again 12345678")).toEqual([
      "12345678",
    ]);
  });

  it("ignores short numbers like dates", () => {
    expect(parseIdCandidates("born 01/02/1990 phone 0700")).toEqual([]);
  });
});

describe("normalizeId", () => {
  it("strips formatting and uppercases", () => {
    expect(normalizeId("12-345 678")).toBe("12345678");
    expect(normalizeId("a-1234567")).toBe("A1234567");
  });
});

describe("buildOcrResult", () => {
  it("extracts a national ID with high confidence and no flags", () => {
    const result = buildOcrResult({
      text: "REPUBLIC OF KENYA\nID NO 12345678",
      confidence: 91.234,
      declaredIdNumber: "12345678",
    });
    expect(result.extractedIdNumber).toBe("12345678");
    expect(result.aiConfidenceScore).toBe(91.23);
    expect(result.aiFlags).toEqual([]);
  });

  it("prefers digit IDs over passport-style candidates", () => {
    const result = buildOcrResult({
      text: "PASS A1234567 ID 87654321",
      confidence: 90,
      declaredIdNumber: null,
    });
    expect(result.extractedIdNumber).toBe("87654321");
  });

  it("flags missing text", () => {
    const result = buildOcrResult({
      text: "nothing readable",
      confidence: 80,
    });
    expect(result.extractedIdNumber).toBeNull();
    expect(result.aiFlags).toContain("no_text");
    expect(result.aiFlags).not.toContain("low_confidence");
  });

  it("flags low confidence", () => {
    const result = buildOcrResult({ text: "12345678", confidence: 42 });
    expect(result.aiFlags).toContain("low_confidence");
  });

  it("does not flag pure formatting differences", () => {
    const result = buildOcrResult({
      text: "ID NO 12345678",
      confidence: 90,
      declaredIdNumber: "12 345678",
    });
    expect(result.aiFlags).toEqual([]);
  });

  it("flags a real mismatch against the declared ID", () => {
    const result = buildOcrResult({
      text: "ID NO 12345678",
      confidence: 90,
      declaredIdNumber: "87654321",
    });
    expect(result.aiFlags).toContain("id_mismatch");
  });

  it("clamps confidence into 0–100", () => {
    expect(
      buildOcrResult({ text: "12345678", confidence: 150 }).aiConfidenceScore
    ).toBe(100);
    expect(buildOcrResult({ text: "", confidence: -5 }).aiConfidenceScore).toBe(
      0
    );
  });
});
