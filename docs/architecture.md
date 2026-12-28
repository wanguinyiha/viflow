# ViFlow — Architecture

## System overview

```
 Browser / PWA (installable, offline fallback)
        │  cookie session (Auth.js JWT)
        ▼
 ┌──────────────────────────────────────────────────────────┐
 │ Next.js 16 (Node runtime)                               │
 │                                                          │
 │  proxy.ts ── rate limiting (POST, per IP+path)           │
 │           └─ auth redirects + role-based route guards    │
 │                                                          │
 │  app/ (pages)          app/api/ (route handlers)         │
 │        │                        │                        │
 │        └──────── lib/ ──────────┘                        │
 │           db (drizzle) · api-auth (requireUser)          │
 │           state-machine · access-code (Ed25519)          │
 │           consent · policy · rate-limit · storage · ocr  │
 └───────┬──────────────────────────────┬───────────────────┘
         │ SQL                          │ child worker (lazy)
         ▼                              ▼
   PostgreSQL 16+                 tesseract.js (local OCR)
   (Drizzle migrations)           writes eng.traineddata once

   uploads/id-documents/<uuid>.<ext>   ← ID photos (auth-gated route)
   SMTP (optional)                     ← invitation / reset emails
```

## Request path

Every request passes `proxy.ts` (Next 16's middleware convention):

1. **Rate limit** — POSTs to credential/signup/reset/registration endpoints are
   counted per address and path in the `rate_limits` table; over-limit requests
   get `429` + `Retry-After`. The address is the one our own proxy saw
   (`lib/client-ip.ts`, `TRUSTED_PROXY_COUNT`), not what the sender claims, so
   the app must run behind a proxy or load balancer. Wrong passwords are also
   counted per account (`lib/login.ts`), whatever address they come from.
2. **API passthrough** — `/api/*` continues to the route handler, where
   `requireUser()` (`lib/api-auth.ts`) re-reads the profile from the DB and
   enforces role allow-lists.
3. **Page guards** — unauthenticated `/dashboard/*` visitors are redirected to
   `/login?redirect=…`; a role mismatch (resident opening `/dashboard/admin`)
   bounces to the caller's own dashboard.

The profile is re-read per request, so role changes and bans apply immediately
— the JWT only proves *who* you are, never *what you may do*.

## Auth

- **Auth.js v5** with the credentials provider: email + password (bcryptjs).
- Sessions are **JWT cookies** (no session table) — cheap to verify, and the
  per-request DB profile read supplies freshness.
- A self-registered account must confirm its email address with a 6-digit code
  before the dashboard or any private API opens (`lib/email-confirmation.ts`).
  Accounts made by an admin, or whose password was set through an emailed link,
  count as confirmed. **Without SMTP settings this check is off**, because no
  code could arrive, so production needs SMTP.
- Registration is open (residents/visitors self-signup with DPA consent);
  admin/guard accounts are created by an admin.
- A self-registered resident belongs to no hostel until an admin approves their
  request (`residency_requests`, `lib/residency.ts`) and picks the room.
- Deactivating a user ends their sessions, blocks login, frees their room and
  cancels their planned visits. It can be undone; the role is kept.
- Password reset and invitations travel by email (Nodemailer). Without SMTP
  settings no email is sent; in development the reset link is printed in the
  terminal instead. It is never logged in production.

## Multi-tenancy

Shared database, shared schema, row-level scoping — `hostels` is the tenant
root:

```
hostels
  ├─ profiles (admin/resident/guard/visitor users)      → hostel_id
  ├─ rooms                                               → hostel_id
  ├─ invitations                                         → hostel_id
  └─ visits                                              → hostel_id
```

Resident ↔ room linkage lives in `resident_profiles`; visitor details in
`visitor_profiles`. Admin and guard queries filter by the caller's hostel
(`lib/tenancy.ts`). Tables without a `hostel_id` are scoped through a related
row (`lib/tenant-scopes.ts`); a visitor is visible to a hostel once invited to
it. Both fail closed: a user or row without a hostel matches nothing. Schema-per-tenant was rejected as
overkill for the scale and migration burden.

### Rooms and residents

A room holds up to `capacity` residents. Every move in, out or between rooms
goes through `lib/residency.ts`, which locks the room before counting, so two
admins cannot fill the last place twice. When a resident changes room, their
planned visits follow.

Admins add many rooms at once from a CSV file (`lib/room-import.ts`). The same
endpoint previews and saves; saving is all or nothing and never changes a room
that exists. "A-04", "04" and "4" in block A count as the same room.

### Housekeeping

Each server runs `lib/cleanup.ts` one minute after it starts and then hourly
(`lib/schedule-cleanup.ts`). It marks unused invitations as expired and deletes ID
photos once every hostel that invited the visitor has passed its own limit
(`hostels.id_photo_days`, 90 by default). Every step can be repeated safely, so
several servers may run it. This needs a server that keeps running, not
serverless functions.

### Roll call and curfew

`/dashboard/admin/roll-call` lists the visitors inside, and downloads them together
with all residents by room. Each download is audited. `lib/curfew.ts` decides when
a visitor must leave: the hostel's curfew on the day they came in, or the end of
the visit when the hostel has no curfew. Every five minutes
`lib/curfew-alerts.ts` tells the admins, guards and host about anyone who stayed
longer, once per visit (`visits.late_alert_at`).

### Failed loads

Dashboard pages load with `fetchJson` and pass failures to `useLoadError`, which
shows `app/dashboard/error.tsx`. An empty list therefore always means "none".

### Time

A day always means a Kenyan day (`lib/hostel-time.ts`), whatever time zone the
server, database or browser uses. Never call `toLocaleString` or `setHours`
directly for hostel dates.

## Domain state machine

Statuses are only ever moved through the tables in `lib/state-machine.ts`;
`checkVisitTransition` / `checkInvitationTransition` return a violation
message instead of throwing (fail-closed: unknown statuses are violations).

**Invitations**

```
pending ──▶ accepted ──▶ declined | cancelled | expired
   │
   └────────▶ declined | cancelled | expired
```

**Visits**

```
pending ─▶ authorized ─▶ checked_in ─▶ checked_out
   │           │             │
   └───────────┴─────────────┴──▶ denied | cancelled | expired
```

Terminal states (`checked_out`, `denied`, `cancelled`, `expired`,
`declined`) have no outgoing edges. Check-in is special: a guard admits a
visitor from an invitation in `pending` or `accepted`
(`INVITATION_ENTRY_STATES`) — that creates a *visit* rather than mutating the
invitation status itself.

**Entry rules** (`lib/visit-rules.ts`, `lib/visit-window.ts`) apply on every
check-in, inside one transaction with the rows locked:

- The invitation is still `pending` or `accepted`. Cancelling or declining one
  closes its visit in the same transaction.
- The time is between one hour before the start and the end. Without an end
  date, a visit lasts 24 hours from its start.
- The resident has fewer than four visitors inside. Creating an invitation
  also requires fewer than four visitors planned for overlapping dates.

### Deliveries

A guard lets a courier in for 15, 30 or 60 minutes without an invitation
(`deliveries`, `app/api/guard/deliveries`). The resident is told, the courier is
compared with the watchlist, and appears on the roll call until the guard marks
them as gone. Late couriers are reported like late visitors. Their details are
deleted 90 days after they leave. This needs a connection.

### Watchlist

Admins list people who may not enter their hostel (`watchlist_entries`).
`lib/watchlist.ts` compares each visitor with the list of that hostel only:

- **ID number or email** matches block the check-in, on the server too.
- **Name, phone, number plate or the number read from the ID photo** only warn.
  The guard must confirm it is a different person, which is audited.

Guards see the listed name, what matched and the end of the ID number, never the
reason. The admins are alerted when a match is turned away. The offline list
carries the same warnings. An entry that was made offline anyway is saved, because
it happened, and the admins are alerted.

## Offline access codes

The offline story is signature-based, not QR-based (see
[tools.md](tools.md)):

1. The server collects everyone inside, plus visit/invitation codes usable now
   or within 48 hours, into an `AccessSnapshot` (each entry carries its own
   `nbf` and `exp`, in Unix seconds).
2. `signSnapshot()` signs a canonical JSON serialization with the server's
   **Ed25519 private key** (`ACCESS_CODE_PRIVATE_KEY`).
3. The guard's PWA downloads the `SignedSnapshot` while online and keeps it
   for offline use.
4. Offline, `lookupSnapshot()` verifies the signature with the public key
   *in the browser* (WebCrypto — no server round-trip), resolves the typed
   code, and enforces per-entry start and expiry. The key arrives inside the
   page, not next to the snapshot, so editing the stored data is noticed.
5. Check-ins and check-outs made offline wait in the browser
   (`lib/gate-queue.ts`) and are sent in order to
   `/api/guard/offline-actions`. They carry how long ago they happened, so a
   wrong device clock does not matter, and are judged by the rules of that
   moment. Repeats are recognised. What cannot be saved alerts the admins.

Properties:

- **Tamper-proof**: any altered field breaks the signature.
- **Bounded staleness**: entries expire individually; guards see the age of the
  list, are warned after an hour, and can let nobody in on it after a day.
- **Limits**: this protects against edited data and stolen or old lists, not
  against someone who controls the guard's browser completely. Invitations
  without a visit, and denials, still need a connection.
- **No QR infrastructure**: codes are short human-typable strings
  (`VF-XXXXX`); the signature covers the data, so display medium is free.

## Security layers

| Layer | Where |
|-------|-------|
| Rate limiting (login, signup, reset, registration) | `proxy.ts`, `lib/rate-limit.ts`, `lib/login.ts` |
| Role guards (pages) | `proxy.ts` |
| Role guards (API) | `lib/api-auth.ts` `requireUser(roles)` |
| Security headers (content security policy, HSTS, nosniff, frame-deny, referrer, permissions-policy) | `next.config.ts` |
| A password reset ends every older session of that user | `lib/session.ts`, `lib/password-version.ts` |
| DPA consent (versioned, withdrawable) | `lib/policy.ts`, `lib/consent.ts` |
| Upload validation (content/size); ID photos served to owner and own-hostel admins, audited | `lib/storage.ts`, `app/api/uploads/[...path]` |
| OCR review flags (human-in-the-loop, never auto-reject) | `lib/ocr.ts` |
| Zod validation on every mutating route | per-route schemas |
| Audit log of sensitive actions | `audit_logs` table |

## Data model (23 tables)

- **Identity**: `profiles`, `password_reset_tokens`, `email_codes`, `consents`
- **Tenancy**: `hostels`, `rooms`
- **Domain**: `resident_profiles`, `residency_requests`, `visitor_profiles`, `vehicles`,
  `favourite_visitors`
- **Lifecycle**: `invitations`, `visits`, `visit_logs`, `verifications`,
  `watchlist_entries`, `deliveries`
- **Platform**: `audit_logs`, `activity_reviews`, `notifications`,
  `idempotency_keys`, `domain_events`, `rate_limits`

Migrations are generated with drizzle-kit and applied by
`npm run db:migrate` (`drizzle/*.sql`).

## Conventions

- **Response shape**: pages read snake_case, so `json()` from
  `lib/api-response.ts` recursively converts Drizzle's camelCase to
  snake_case. Exceptions that intentionally return raw shapes are documented
  in `lib/api-response.ts`.
- **DB errors**: never string-match Drizzle messages — `pgErrorCode(err)`
  maps Postgres SQLSTATE (e.g. `23505` unique violation → idempotent success).
- **Idempotency**: visitor registration reuses an existing profile for the
  same email; unique violations on visit rows resolve to success.
- **Seeding**: `lib/seed.ts` backs both `POST /api/seed` (admin-only) and
  `npm run seed:demo` (bootstrap when the DB has no profiles).
