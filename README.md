# ViFlow

[![CI](https://github.com/wanguinyiha/viflow/actions/workflows/ci.yml/badge.svg)](https://github.com/wanguinyiha/viflow/actions/workflows/ci.yml)

Visitor management for rented university hostels, where each student has their own
room. Residents invite visitors, guards verify arrivals
**online or fully offline** through signed access codes. Built with Next.js,
Postgres, Drizzle, and Auth.js.

## Features

- **Four roles** — admin, resident, guard, visitor, each with its own dashboard
  and proxy-enforced route guards
- **Invitation → visit lifecycle** enforced by an explicit state machine
  (no sneaky status jumps: `authorized → checked_in → checked_out`)
- **Offline guard verification** — guards download an Ed25519-signed snapshot and
  verify visit codes with zero connectivity; signatures verify in the browser.
  Check-ins and check-outs made offline are sent once the connection is back
- **Photo check at the gate** — the visitor's face next to their ID, enlargeable, and
  only while that visitor may enter. On a simulated slow 4G phone both photos appear
  within 3 seconds ([how it was measured](tests/load/README.md#one-guard-with-a-phone))
- **Quick invitations** — a resident invites somebody in one short form, shares the
  code through WhatsApp, and sees when the visitor arrives
- **Help with photos** — the visitor's own phone checks for blur and bad light
  before anything is sent
- **Live board and audit search** — the admin sees who is inside right now, and can
  search everything that was recorded
- **Watchlist** — an ID number or email on the hostel's list blocks entry; a
  similar name, phone or number plate only warns the guard
- **One student per room** — two students cannot be given the same room, not even by
  two admins at the same moment
- **Delivery pass** — couriers get in for 15 to 60 minutes without an invitation
- **Resident onboarding** — residents sign up themselves, confirm their email
  address and are approved by an admin; rooms can be imported from a CSV file
- **Installable PWA** with an offline fallback page and cache strategy that
  never caches authenticated API responses
- **Local ID OCR** — uploaded ID photos are read with tesseract.js on the server;
  extracted numbers land with a confidence score and review flags
  (`id_mismatch`, `low_confidence`, …) for human review, never auto-rejection
- **DPA consent tracking** — versioned privacy-policy acceptance on signup,
  withdrawable at any time
- **Limited storage of photos** — faces and IDs are deleted after a number of days that each
  hostel sets itself (90 by default)
- **Abuse protection** — limits per address on login, signup, and password
  reset, a limit on wrong passwords per account, and strict security headers
- **Multi-tenant** — hostels are the tenant root; profiles, rooms, visits, and
  invitations all scope to a `hostelId`

## Screenshots

The people are invented; the face and the ID card are drawings.

**Guard** — comparing a visitor with their ID, then the same code without a connection:

<p>
  <img src="docs/screenshots/guard-verify.png" width="60%" alt="Guard page on a computer: a visit code, and next to it the visitor's face, their ID photo, room and resident, with buttons to check in or deny">
  <img src="docs/screenshots/guard-verify-phone.png" width="18%" alt="The same photo check on a phone">
  <img src="docs/screenshots/guard-offline-phone.png" width="18%" alt="The visit found in the signed offline list on a phone without a connection">
</p>

**Admin** — who is inside now, and the audit log:

<p>
  <img src="docs/screenshots/admin-dashboard.png" width="48%" alt="Admin dashboard with a live list of the visitors inside and totals below it">
  <img src="docs/screenshots/admin-audit.png" width="48%" alt="Audit log with search, a filter by action and dates">
</p>

**Resident** — inviting somebody, following visitors and sharing the code:

<p>
  <img src="docs/screenshots/resident-invite.png" width="56%" alt="Invitation form with email, name, date and reason">
  <img src="docs/screenshots/resident-dashboard-phone.png" width="19%" alt="Resident's phone: today's visitors and whether each is expected, inside or gone">
  <img src="docs/screenshots/resident-share-phone.png" width="19%" alt="Resident's phone: the visit code with buttons to share it">
</p>

**Visitor** — help with the photos, and the finished pass:

<p>
  <img src="docs/screenshots/visitor-dashboard.png" width="56%" alt="Visitor dashboard with the current visit, profile and privacy consent">
  <img src="docs/screenshots/visitor-photos-phone.png" width="19%" alt="Photo guide on a phone, with a photo that passed the check">
  <img src="docs/screenshots/visitor-pass-phone.png" width="19%" alt="Visitor pass on a phone with a QR code, the visit code, room and times">
</p>

More pictures, and how to renew them: [capture guide](docs/capture-guide.md).

## Tech stack

| Layer | Choice |
|-------|--------|
| Framework | Next.js 16 (App Router, Route Handlers, `proxy.ts`) |
| Language | TypeScript (strict) |
| Database | PostgreSQL 16+ with Drizzle ORM |
| Auth | Auth.js v5 (credentials + JWT session, per-request profile re-read) |
| Styling | Tailwind CSS 4 |
| Validation | Zod |
| OCR | tesseract.js (local, no cloud AI) |
| Email | Nodemailer (skipped when unset — fine for dev) |
| Tests | Vitest (unit + integration) · Playwright (e2e, 4 browser projects) |
| PWA | Hand-rolled service worker + manifest |

Architecture and database diagram: [docs/architecture.md](docs/architecture.md) ·
Decisions and what they cost: [docs/decisions.md](docs/decisions.md) ·
Threats and open risks: [docs/threat-model.md](docs/threat-model.md) ·
Why these tools: [docs/tools.md](docs/tools.md)

## Quickstart

### Prerequisites

- Node.js 22+
- PostgreSQL 16+ (or Docker — see below)

### 1. Configure

```bash
cp .env.example .env
```

Then edit `.env`:

| Variable | How to get it |
|----------|---------------|
| `DATABASE_URL` | Point at your Postgres, e.g. `postgres://postgres@127.0.0.1:5432/viflow` |
| `AUTH_SECRET` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
| `ACCESS_CODE_PRIVATE_KEY` / `ACCESS_CODE_PUBLIC_KEY` | `npm run key:generate` (offline snapshot signing) |
| `SMTP_*` | Your mail server. Optional for local work, required in production |
| `TRUSTED_PROXY_COUNT` | Optional, see [Running it for real](#running-it-for-real) |

Create the databases:

```bash
createdb viflow
createdb viflow_test
```

### 2. Install, migrate, seed

```bash
npm ci
npm run db:migrate
npm run seed:demo        # demo data — only runs on an empty database
```

### 3. Run

```bash
npm run dev
```

> **Dev vs. production speed** — `next dev` ships ~3.7 MB of JavaScript per
> page (React dev + devtools) and compiles each route the first time you open
> it, so first loads take seconds. The production build ships ~600 KB and
> renders in a few hundred milliseconds:
>
> ```bash
> npm run start:prod    # next build && next start → http://localhost:3000
> ```
>
> Use `npm run dev` while editing and `npm run start:prod` to see the real
> performance.

Open http://localhost:3000 and sign in with a demo account:

| Role | Email | Password |
|------|-------|----------|
| Admin | `admin@viflow.com` | `admin123` |
| Resident | `resident@viflow.com` | `resident123` |
| Guard | `guard@viflow.com` | `guard123` |
| Visitor | `visitor@viflow.com` | `visitor123` |

### Troubleshooting

- **Login fails with `ECONNREFUSED … port 5434`** — the local dev Postgres
  cluster (`.pgdata`) isn't running. Start it with `npm run db:start`
  (`npm run db:status` to check, `npm run db:stop` to shut it down), then
  retry. In Docker, use `docker compose up -d postgres` instead.
- **First page load is slow in `next dev`** — Turbopack compiles each route
  on first hit; subsequent requests are fast. Use `npm run build` +
  `npm run start` for production-speed rendering.

### Production build

```bash
npm run build
npm run start
```

## Docker

```bash
docker compose up --build -d
```

This starts Postgres, brings the database up to date and starts the app
(health-checked against `GET /api/health`). For demo data, run this **once** from
the host:

```bash
DATABASE_URL=postgres://postgres:viflow_dev@127.0.0.1:5432/viflow npm run seed:demo
```

(PowerShell: `$env:DATABASE_URL="…" ; npm run seed:demo`)

Notes:

- `AUTH_SECRET` must be set in `.env`, and `ACCESS_CODE_*` for offline use.
- Set `AUTH_URL` to the address people use. Links in emails start with it.
- `POST /api/seed` needs an admin login and is blocked in production unless
  `ALLOW_SEED=true`.
- Uploaded photos persist in `./uploads` (bind-mounted into the container).

## Running it for real

The [runbook](docs/runbook.md) covers the first deployment, updates, going back a
version, backups and what to do when something breaks. In short:

- **Use a host that keeps the server running** (a container or VM, not
  serverless functions). Expired photos are deleted and late couriers
  reported by jobs inside the server.
- **Put it behind a proxy or load balancer** that adds the caller's address to
  `X-Forwarded-For`. Without one, callers can invent their address and avoid the
  limits per address. Set `TRUSTED_PROXY_COUNT=2` when a CDN stands in front of
  the host's own proxy.
- **Set up SMTP.** New accounts confirm their email address with a code.
- **Keep `./uploads` on permanent storage.** It holds the visitors' photos.
- **Back up daily** with `npm run db:backup`, and keep the copy on another machine.
- **Have the privacy policy checked.** The text in the app is a placeholder, not
  legal advice.

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` / `build` / `start` | Develop / production build / serve |
| `npm run lint` · `npx tsc --noEmit` | ESLint · typecheck |
| `npm test` · `npm run test:watch` | Vitest unit + integration (needs `TEST_DATABASE_URL`) |
| `npm run test:e2e` | Playwright e2e (chromium, firefox, webkit, mobile) |
| `npm run db:migrate` / `db:generate` / `db:studio` | Apply / generate / browse migrations |
| `npm run db:start` / `db:stop` / `db:status` | Control the local `.pgdata` dev cluster (port 5434) |
| `npm run db:backup` | Save the database and the photos in one folder ([restoring](docs/runbook.md)) |
| `npm run seed:demo` | Seed demo data **only if** the DB has no profiles |
| `npm run key:generate` | Ed25519 keypair for offline access codes |
| `node scripts/pwa-smoke.mjs` | PWA smoke (manifest, service worker, offline) |
| `node scripts/stage6-smoke.mjs` | Security smoke (headers, rate limits, consent, OCR, uploads) |

## Testing

- **Unit + integration** — Vitest against a throwaway database
  (`TEST_DATABASE_URL`); route handlers are tested directly with mocked auth.
- **E2E** — Playwright in Chromium, with Firefox, WebKit and an iPhone profile
  available for local runs. The suite shares one database, so it runs with
  `workers: 1`. **It replaces everything in the database of the server on port
  3000 with demo data**, so never point it at data you want to keep.
- **Accessibility** — axe checks every page of every role against WCAG A and AA, in
  light and dark mode, as part of the e2e suite.
- **CI** — every push/PR runs lint, typecheck, the full Vitest suite, a
  production build, the chromium e2e suite against a fresh Postgres service
  container, and a start of the Docker image (`.github/workflows/ci.yml`).
- **Load** — a k6 test of a busy gate and a timed lookup on a phone, run by hand:
  [how, and the measured results](tests/load/README.md).

What is covered and what is not: [docs/test-summary.md](docs/test-summary.md).

## Project structure

```
viflow/
├── app/                  # App Router pages + API route handlers
├── components/           # React components (dashboard shell, forms, …)
├── lib/                  # db, auth, state machine, OCR, consent, storage, …
├── drizzle/              # SQL migrations (drizzle-kit)
├── proxy.ts              # Auth/RBAC redirects + API rate limiting
├── public/               # Icons, service worker (sw.js), manifest
├── scripts/              # migrate, seed, key generation, smoke tests
├── tests/                # unit · integration · e2e · load
└── docs/                 # architecture, decisions, threat model, runbook, tests
```

## Docs

- [Architecture](docs/architecture.md) — auth, tenancy, state machine, offline codes, database diagram
- [Decision records](docs/decisions.md) — the main choices, their cost, when to reconsider
- [Threat model](docs/threat-model.md) — what is protected, how it is tested, what is still open
- [Runbook](docs/runbook.md) — deploying, backups, incidents
- [Tools & trade-offs](docs/tools.md) — why each dependency was chosen
- [Interview Q&A](docs/interview-qa.md) — design decisions explained
- [Testing strategy](docs/testing-strategy.md) and [summary](docs/test-summary.md) — approach, coverage, known gaps
- [Screenshot guide](docs/capture-guide.md) — how the pictures above are made
