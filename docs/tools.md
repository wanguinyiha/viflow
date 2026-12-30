# Tools & trade-offs

Why each dependency is in the stack — and what was considered and rejected.

## Chosen

| Tool | Role | Why |
|------|------|-----|
| **Next.js 16** | App Router, Route Handlers, `proxy.ts` | One codebase for UI + API; the `proxy.ts` convention gives centralized auth redirects and rate limiting before any handler runs. App Router server components keep data fetching close to the data. |
| **React 19** | UI | Concurrent rendering, stable server-component story; matches Next 16 expectations. |
| **TypeScript (strict)** | Type safety | Branded IDs, exhaustive state-machine unions, and Drizzle's inferred row types catch a whole class of lifecycle bugs at compile time. |
| **PostgreSQL 16+** | Database | Relational fit (visits reference invitations reference residents reference hostels), real transactions for lifecycle writes, `pgcrypto`-free Ed25519 handled in app code. |
| **Drizzle ORM** | Data layer | SQL-first: migrations are plain SQL you can read, queries compile to exact SQL (no N+1 magic), and row types are inferred from the schema. Chosen over Prisma for its thinner runtime and transparent SQL. |
| **Auth.js v5** | Authentication | Credentials provider + JWT sessions with zero session-table churn; the app re-reads the profile per request so authorization stays server-side and fresh. Migrated off Supabase Auth to own the stack end-to-end. |
| **Zod** | Validation | One schema per route, shared by client forms and server handlers; v4's `z.email()` keeps handlers terse. |
| **Tailwind CSS 4** | Styling | Design tokens (ink/paper/azure palette) as CSS variables; utility classes keep the dashboard shell component-driven without a CSS-in-JS runtime. |
| **Vitest** | Unit + integration tests | Vite-native speed, real route handlers tested as plain functions with mocked auth, jsdom where a test needs a page. |
| **Playwright** | E2e tests | Four browser projects (chromium/firefox/webkit/iPhone) catch layout- and engine-specific breakage; traces on failure make CI debugging bearable. |
| **tesseract.js** | ID OCR | Runs entirely on the server — visitor ID photos never leave the infrastructure for a cloud vision API (privacy + cost). Its result is only a hint for the guard, with a confidence score. |
| **Nodemailer** | Email | SMTP-optional: unset in dev (emails skipped), configured in prod. No vendor lock-in. |
| **qrcode.react** | QR rendering | Draws the visit code on the visitor's pass. Guards can always type the code instead. |
| **lucide-react** | Icons on the home page | Only the icons that are used end up in the page. |

## Rejected

| Alternative | Why not |
|-------------|---------|
| **Supabase** (original) | Auth + storage + RLS were convenient, but the brief called for plain Postgres: portable, self-hostable, no vendor coupling. Fully migrated (auth → Auth.js, storage → local `uploads/`, RLS → explicit scoping). |
| **QR-based offline verification** | QR codes need camera permission, are hard to type by hand, and add a scanning UX for guards. Short codes + an **Ed25519-signed snapshot** give tamper-proof offline verification with zero hardware assumptions. (The QR code on the pass only repeats the visit code.) |
| **Cloud OCR (AWS Textract, Google Vision)** | Per-image cost, data-protection friction (ID documents crossing the network), and a hard availability dependency. Local tesseract.js keeps the promise "IDs stay on your server". |
| **Prisma** | Heavier runtime, generated client churn, and SQL that's harder to eyeball. Drizzle's schema-as-code matched the team's SQL-first preference. |
| **DB session table** | Every request would hit Redis/Postgres just to read a session. JWT cookie + per-request *profile* read buys freshness only where it matters (authorization), not for session existence. |
| **Redis-backed rate limiting** | One more service to run. The limits sit on a few rarely called endpoints that query Postgres anyway, so counting there costs one extra statement and already survives restarts and works across servers. |
| **Schema-per-tenant multi-tenancy** | Migration and connection-pool complexity for isolation that row-level `hostel_id` scoping already provides at this scale. |
| **Monorepo / separate API service** | One Next.js app serves both; splitting would add deploy surface without a scaling need. |

## Deliberate limitations (documented, not accidental)

- **Rate limits use fixed periods**, so a burst around the end of a period can
  reach twice the limit. They need a proxy in front that sets
  `X-Forwarded-For`; without one, a caller can fake their address.
- **OCR is best-effort** — failures register the visitor anyway with an
  `ocr_failed` flag; humans review, the machine never auto-rejects.
- **Offline snapshot has bounded staleness** — entries carry individual
  `exp` timestamps; guards see the age of the list, are warned after an hour,
  and can let nobody in on it after a day.
- **Emails are fire-and-forget** — no retry queue; SMTP is optional.
