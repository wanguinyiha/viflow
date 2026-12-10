// Stage 6 production smoke: headers, rate limit, DPA consent, OCR + uploads.
// Requires a running production server (BASE_URL, default :3000) and the
// local Postgres. Usage: node scripts/stage6-smoke.mjs
import { request as pwRequest, chromium } from "@playwright/test";
import pg from "pg";

const base = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const SMOKE_EMAILS = [
  "smoke-ocr@example.com",
  "smoke-ocr2@example.com",
  "smoke-consent@example.com",
  "smoke-no-consent@example.com",
];

// ── 0. Clean leftovers from previous runs (idempotent) ─────────────────
const client = new pg.Client({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:5434/viflow",
});
await client.connect();
await client.query(`DELETE FROM profiles WHERE email = ANY($1)`, [
  SMOKE_EMAILS,
]);

// ── 1. Security headers ────────────────────────────────────────────────
const home = await fetch(base + "/");
check(
  "security headers",
  home.headers.get("x-content-type-options") === "nosniff" &&
    home.headers.get("x-frame-options") === "DENY" &&
    home.headers.get("referrer-policy") === "strict-origin-when-cross-origin",
  `nosniff=${home.headers.get("x-content-type-options")}`
);

// ── 2. Rate limiting (forgot-password: 5 / 10 min) ─────────────────────
let limitedAt = null;
for (let i = 0; i < 6; i++) {
  const res = await fetch(base + "/api/auth/forgot-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: `smoke-probe-${i}@example.com` }),
  });
  if (res.status === 429) {
    limitedAt = { attempt: i + 1, retryAfter: res.headers.get("retry-after") };
    break;
  }
}
check(
  "rate limit returns 429",
  limitedAt !== null && Number(limitedAt.retryAfter) > 0,
  limitedAt ? `429 at attempt ${limitedAt.attempt}, Retry-After ${limitedAt.retryAfter}s` : "never limited"
);

// ── 3. DPA consent on signup ───────────────────────────────────────────
const noConsent = await fetch(base + "/api/auth/register", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    fullName: "Smoke No Consent",
    email: "smoke-no-consent@example.com",
    password: "secret123",
    role: "visitor",
    consent: false,
  }),
});
check("signup without consent → 400", noConsent.status === 400, `status ${noConsent.status}`);

const withConsent = await fetch(base + "/api/auth/register", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    fullName: "Smoke Consent",
    email: "smoke-consent@example.com",
    password: "secret123",
    role: "visitor",
    consent: true,
  }),
});
check("signup with consent → 201", withConsent.status === 201, `status ${withConsent.status}`);

// ── 4. OCR registration (multipart, real tesseract) ────────────────────
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 480, height: 220 } });
await page.setContent(
  `<body style="margin:0;background:#fff;font-family:monospace;font-weight:700;font-size:44px;color:#000;padding:36px">ID NO<br>12345678</body>`
);
const png = await page.screenshot();
await browser.close();

const form = new FormData();
form.append("email", "smoke-ocr@example.com");
form.append("fullName", "OCR Smoke");
form.append("phone", "+254700000009");
form.append("idNumber", "87654321"); // declared ≠ extracted → id_mismatch expected
form.append("vehiclePlate", "N/A");
form.append("consent", "true");
form.append("file", new File([png], "id.png", { type: "image/png" }));

const t0 = Date.now();
const ocrRes = await fetch(base + "/api/visitor/register", {
  method: "POST",
  body: form,
});
const ocrBody = await ocrRes.json().catch(() => ({}));
check(
  "OCR multipart registration → 200",
  ocrRes.status === 200 && ocrBody.success === true,
  `status ${ocrRes.status} in ${((Date.now() - t0) / 1000).toFixed(1)}s`
);

// ── 5. DB row: stored file + OCR columns ───────────────────────────────
const { rows } = await client.query(
  `SELECT id, user_id, id_document_url, extracted_id_number, ai_confidence_score, ai_flags
   FROM visitor_profiles WHERE email = 'smoke-ocr@example.com'`
);
const row = rows[0];
check(
  "OCR columns persisted",
  !!row &&
    row.extracted_id_number === "12345678" &&
    Array.isArray(row.ai_flags) &&
    row.ai_flags.includes("id_mismatch") &&
    !!row.id_document_url,
  row
    ? `extracted=${row.extracted_id_number} confidence=${row.ai_confidence_score} flags=${JSON.stringify(row.ai_flags)}`
    : "no row"
);

// ── 6. Consent status + withdrawal for the signed-up user ──────────────
const ctx = await pwRequest.newContext({ baseURL: base });
const csrf = await (await ctx.get("/api/auth/csrf")).json();
await ctx.post("/api/auth/callback/credentials", {
  form: {
    email: "smoke-consent@example.com",
    password: "secret123",
    csrfToken: csrf.csrfToken,
    callbackUrl: base,
    json: "true",
  },
});
const consentGet = await ctx.get("/api/me/consent");
const consentJson = await consentGet.json();
check(
  "consent status granted",
  consentGet.status() === 200 && consentJson.status === "granted",
  `status ${consentJson.status} v${consentJson.policy_version}`
);
const consentPost = await ctx.post("/api/me/consent");
const consentAfter = await consentPost.json();
check(
  "consent withdrawal",
  consentPost.status() === 200 && consentAfter.status === "withdrawn",
  `status ${consentAfter.status}`
);

// ── 7. Uploads require auth ────────────────────────────────────────────
if (row?.id_document_url) {
  const anon = await fetch(base + row.id_document_url);
  check("anonymous upload fetch → 401", anon.status === 401, `status ${anon.status}`);
  const authed = await ctx.get(row.id_document_url);
  check(
    "signed-in upload fetch → 200 image",
    authed.status() === 200 &&
      (authed.headers()["content-type"] ?? "").startsWith("image/"),
    `status ${authed.status()} type ${authed.headers()["content-type"]}`
  );
}

// ── Cleanup smoke data ─────────────────────────────────────────────────
await client.query(`DELETE FROM profiles WHERE email = ANY($1)`, [
  SMOKE_EMAILS,
]);
await client.end();
await ctx.dispose();

if (row?.id_document_url) {
  const { unlink } = await import("node:fs/promises");
  const fileName = row.id_document_url.split("/").pop();
  await unlink(`uploads/id-documents/${fileName}`).catch(() => {});
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
