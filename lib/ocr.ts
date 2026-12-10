import type { createWorker } from "tesseract.js";

/**
 * Local OCR for identity documents (tesseract.js — no cloud AI).
 * The heavy pure-text logic is separated from the Tesseract call so unit
 * tests never need language data.
 */
export type OcrResult = {
  extractedIdNumber: string | null;
  aiConfidenceScore: number | null;
  aiFlags: string[];
};

/** Plausible ID numbers in OCR text: 6–10 digit runs, or passport-style refs. */
export function parseIdCandidates(text: string): string[] {
  const digitRuns = text.match(/\b\d{6,10}\b/g) ?? [];
  const passportStyle = text.match(/\b[A-Za-z]{1,3}-?\d{6,10}\b/g) ?? [];
  return [...new Set([...digitRuns, ...passportStyle])];
}

export function normalizeId(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

/** Turn raw Tesseract output into the visitor_profiles AI columns. */
export function buildOcrResult(opts: {
  text: string;
  confidence: number;
  declaredIdNumber?: string | null;
}): OcrResult {
  const { text, confidence, declaredIdNumber } = opts;
  const flags: string[] = [];

  const candidates = parseIdCandidates(text);
  const digits = candidates.filter((c) => /^\d+$/.test(c));
  const alphanumeric = candidates.filter((c) => !/^\d+$/.test(c));
  // National-ID style numbers win over longer digit runs (dates, barcodes).
  const extracted = digits[0] ?? alphanumeric[0] ?? null;

  const score =
    Math.round(Math.max(0, Math.min(100, confidence)) * 100) / 100;

  if (!extracted) flags.push("no_text");
  if (score < 60) flags.push("low_confidence");
  if (
    extracted &&
    declaredIdNumber &&
    normalizeId(extracted) !== normalizeId(declaredIdNumber)
  ) {
    flags.push("id_mismatch");
  }

  return {
    extractedIdNumber: extracted,
    aiConfidenceScore: score,
    aiFlags: flags,
  };
}

type TesseractWorker = Awaited<ReturnType<typeof createWorker>>;

let workerPromise: Promise<TesseractWorker> | null = null;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

async function getWorker(): Promise<TesseractWorker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import("tesseract.js");
      // Bootstrap can hang if the worker fails to start — never wedge a request.
      return await withTimeout(createWorker("eng"), 45_000, "OCR worker start");
    })();
    // Allow a retry after a failed start (e.g. language data download error).
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

const OCR_TIMEOUT_MS = 30_000;

export async function extractIdFromImage(
  buffer: Uint8Array,
  opts: { declaredIdNumber?: string | null } = {}
): Promise<OcrResult> {
  const worker = await getWorker();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("OCR timed out")),
      OCR_TIMEOUT_MS
    );
  });

  try {
    const { data } = await Promise.race([
      worker.recognize(Buffer.from(buffer)),
      timeout,
    ]);
    return buildOcrResult({
      text: data.text ?? "",
      confidence: data.confidence ?? 0,
      declaredIdNumber: opts.declaredIdNumber ?? null,
    });
  } finally {
    clearTimeout(timer);
  }
}
