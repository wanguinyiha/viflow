# Setup in detail

The short version is in the [README](../README.md#getting-started).

## Settings

| Variable | How to get it |
|----------|---------------|
| `DATABASE_URL` | Point at your Postgres, e.g. `postgres://postgres@127.0.0.1:5432/viflow` |
| `AUTH_SECRET` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
| `ACCESS_CODE_PRIVATE_KEY` / `ACCESS_CODE_PUBLIC_KEY` | `npm run key:generate` (offline snapshot signing) |
| `SMTP_*` | Your mail server. Optional for local work, required in production |
| `TRUSTED_PROXY_COUNT` | Optional, see [Running it for real](#running-it-for-real) |

## Troubleshooting

- **Login fails with `ECONNREFUSED … port 5434`** — the local dev Postgres
  cluster (`.pgdata`) isn't running. Start it with `npm run db:start`
  (`npm run db:status` to check, `npm run db:stop` to shut it down), then
  retry. In Docker, use `docker compose up -d postgres` instead.
- **First page load is slow in `next dev`** — Turbopack compiles each route
  on first hit; subsequent requests are fast. Use `npm run build` +
  `npm run start` for production-speed rendering.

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

The [runbook](runbook.md) covers the first deployment, updates, going back a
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
| `npm run db:backup` | Save the database and the photos in one folder ([restoring](runbook.md)) |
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
  [how, and the measured results](../tests/load/README.md).

What is covered and what is not: [docs/test-summary.md](test-summary.md).
