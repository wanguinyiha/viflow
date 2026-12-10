# LinkedIn carousel — 8 slides

Copy for the portfolio post. Pair each slide with the asset named in
[capture-guide.md](capture-guide.md). Keep the post's intro short; the
carousel carries the story.

---

**Slide 1 — Hook** (`01-dashboard-admin.png`)

> I built a hostel visitor-management system that works **fully offline**.
>
> Residents invite visitors. Guards verify them — even with zero signal.

---

**Slide 2 — The problem** (`02-register-visitor.png`)

> Paper logbooks don't scale:
>
> • Who visited whom, and when?
> • Is this person actually expected?
> • What happens when the network dies at the gate?
>
> ViFlow replaces the book with an auditable, role-based flow.

---

**Slide 3 — The lifecycle** (`code-state-machine.png`)

> Visits aren't free-form statuses — they're a state machine.
>
> `pending → authorized → checked_in → checked_out`
>
> Illegal transitions are rejected in one place
> (`lib/state-machine.ts`), so no code path can skip a step.

---

**Slide 4 — The offline trick** (`code-access-sign.png` + `04-guard-verify.png`)

> The gate has no signal? No problem.
>
> Guards download an **Ed25519-signed snapshot** of valid codes. The
> browser verifies the signature locally — a forged snapshot fails in one
> check, and every code carries its own expiry.

---

**Slide 5 — Security by default** (`code-proxy-ratelimit.png`)

> Before any request reaches business logic:
>
> • per-IP rate limits on login / signup / password reset
> • role-based redirects at the proxy
> • strict security headers
>
> Defense in depth, one file: `proxy.ts`.

---

**Slide 6 — Privacy-first AI** (`code-ocr-flags.png` + `05-admin-visitors.png`)

> ID photos are OCR'd **on the server** with tesseract.js — they never
> leave the infrastructure.
>
> And the output is advisory only: extracted number + confidence + flags
> like `id_mismatch`. A human approves. The machine never auto-rejects.

---

**Slide 7 — Built to be trusted** (`code-ci.png`)

> Every PR runs:
>
> ✅ ESLint + strict TypeScript
> ✅ 135 unit/integration tests against real Postgres
> ✅ production build
> ✅ Playwright e2e across 4 browser projects
>
> Green badge, no excuses.

---

**Slide 8 — Ship it** (`08-privacy-consent.png` or architecture diagram)

> Stack: Next.js 16 · Postgres + Drizzle · Auth.js v5 · Tailwind 4 ·
> tesseract.js · Playwright
>
> Full architecture, trade-offs, and code in the repo → [link]
>
> What would you add next? Redis rate limiting? A verification queue?
> Tell me below.

---

## Post copy ( accompany the carousel)

> I spent the last few weeks rebuilding a hostel visitor-management system
> from Supabase to plain Postgres — and made it work offline at the gate.
>
> The interesting parts: an Ed25519-signed snapshot guards verify against
> with zero connectivity, a fail-closed state machine for the visit
> lifecycle, and local OCR so ID photos never leave the server.
>
> 135 tests + a four-project e2e suite run on every PR.
>
> Repo + architecture notes in the comments. #webdevelopment #typescript
> #nextjs #postgresql #security

## Notes

- Link the repo in the **first comment**, not the post body (posts with
  external links get less reach).
- Alt text every image (accessibility + search): e.g. "State machine
  transitions for visits in lib/state-machine.ts".
- Post Tuesday–Thursday, 08:00–10:00 local time.
- Reply to every comment in the first hour.
