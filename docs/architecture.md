# ViFlow — Architecture

## System overview

```
 Browser / PWA (installable, offline fallback)
        │  cookie session (Auth.js JWT)
        ▼
 ┌──────────────────────────────────────────────────────────┐
 │ Next.js 16 (Node runtime)                               │
 │                                                          │
 │  layouts ── login redirects + role-based page guards     │
 │  routes ─── rate limiting (per address) + requireUser    │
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

   uploads/id-documents/<uuid>.<ext>   ← ID photos      (checked route,
   uploads/visitor-photos/<uuid>.<ext> ← visitors' faces  never public)
   SMTP (optional)                     ← invitation / reset emails
```

## Request path

There is no `proxy.ts`: some hosts run it apart from the server, without a
database connection. The checks are in the routes and layouts instead:

1. **Rate limit** — POSTs to credential/signup/reset/registration endpoints are
   counted per address and route (`lib/limit-by-address.ts`) in the `rate_limits` table; over-limit requests
   get `429` + `Retry-After`. The address is the one our own proxy saw
   (`lib/client-ip.ts`, `TRUSTED_PROXY_COUNT`), not what the sender claims, so
   the app must run behind a proxy or load balancer. Wrong passwords are also
   counted per account (`lib/login.ts`), whatever address they come from.
2. **API routes** — `requireUser()` (`lib/api-auth.ts`) re-reads the profile from the DB and
   enforces role allow-lists.
3. **Page guards** — the layouts in `app/dashboard` (`lib/page-access.ts`) send
   people who are not logged in to `/login`; a role mismatch (resident opening
   `/dashboard/admin`) bounces to the caller's own dashboard. These pages hold no
   data themselves; it all comes from the API routes.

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

Each room is let to one student. Every move in, out or between rooms goes through
`lib/residency.ts`, which locks the room before looking, so two admins cannot give it
away twice; a unique index in the database says the same. When a resident changes
room, their planned visits follow. The residents are adults who rent their room: the
system records who visits, never whether a resident is at home.

Admins add many rooms at once from a CSV file (`lib/room-import.ts`). The same
endpoint previews and saves; saving is all or nothing and never changes a room
that exists. "A-04", "04" and "4" in block A count as the same room.

### Housekeeping

Each server runs `lib/cleanup.ts` one minute after it starts and then hourly
(`lib/schedule-cleanup.ts`). It marks unused invitations as expired and deletes the
photos of a visitor once every hostel that invited the visitor has passed its own limit
(`hostels.id_photo_days`, 90 by default). Every step can be repeated safely, so
several servers may run it. This needs a server that keeps running, not
serverless functions.

### Photos at the gate

Visitors add a photo of their face and of their ID, checked for blur and light on
their own phone (`lib/photo-quality.ts`). The guard compares the two next to each
other (`components/PhotoCheck.tsx`). `lib/visitor-photos.ts` decides when a guard
may see them: while the visitor may enter or is inside. Residents never do.

### Live lists

The admin's list of who is inside and the resident's list of expected visitors ask
the server again every 20 to 30 seconds while the page is visible (`lib/use-refresh.ts`).
Asking is simpler than an open connection and survives a bad network.

### Errors

`lib/report-error.ts` writes server errors to the log and, with `ERROR_WEBHOOK_URL`
set, sends a short message that contains no personal data. `lib/check-config.ts` refuses
to start in production without the settings that matter. Deploying, backups and
restoring are in the [runbook](runbook.md).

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
compared with the watchlist, and is shown as inside until the guard marks them as
gone. The guards are told once about a courier who stays too long
(`lib/delivery-alerts.ts`, every five minutes). The details are deleted 90 days after they leave. This needs a connection.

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

The offline list is signed as a whole (why:
[decision 3](decisions.md)):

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
- **Nothing to scan**: codes are short enough to type (`VF-XXXXX`). The QR code on the
  visitor's pass holds the same code, for any scanner that types what it reads.

## Security layers

| Layer | Where |
|-------|-------|
| Rate limiting (login, signup, reset, registration) | `lib/limit-by-address.ts`, `lib/rate-limit.ts`, `lib/login.ts` |
| Role guards (pages) | `lib/page-access.ts`, layouts in `app/dashboard` |
| Role guards (API) | `lib/api-auth.ts` `requireUser(roles)` |
| Security headers (content security policy, HSTS, nosniff, frame-deny, referrer, permissions-policy) | `next.config.ts` |
| A password reset ends every older session of that user | `lib/session.ts`, `lib/password-version.ts` |
| DPA consent (versioned, withdrawable) | `lib/policy.ts`, `lib/consent.ts` |
| Upload validation (content/size); photos served to their owner, admins of the hostel, and guards during the visit, audited | `lib/storage.ts`, `app/api/uploads/[...path]` |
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

The main tables. Lines read as "one hostel has many rooms":

```mermaid
erDiagram
  hostels ||--o{ profiles : "staff and residents"
  hostels ||--o{ rooms : has
  hostels ||--o{ watchlist_entries : keeps
  hostels ||--o{ deliveries : receives
  hostels ||--o{ audit_logs : records
  profiles ||--o| resident_profiles : "lives as"
  profiles ||--o| visitor_profiles : "visits as"
  profiles ||--o{ residency_requests : asks
  profiles ||--o{ consents : gives
  profiles ||--o{ invitations : "resident sends"
  profiles ||--o{ notifications : receives
  rooms ||--o| resident_profiles : "let to one student"
  rooms ||--o{ invitations : "is visited in"
  visitor_profiles ||--o{ vehicles : drives
  visitor_profiles |o--o{ invitations : "is invited by"
  invitations ||--o| visits : "becomes at most one"
  visits ||--o{ visit_logs : "each step"
  visits ||--o{ verifications : "each ID check"

  hostels {
    uuid id PK
    text slug UK
    int id_photo_days
  }
  profiles {
    uuid id PK
    text email UK
    enum role
    uuid hostel_id FK
    timestamptz deactivated_at
  }
  rooms {
    uuid id PK
    uuid hostel_id FK
    text block
    text room_number
  }
  visitor_profiles {
    uuid id PK
    uuid user_id FK
    text id_number
    text photo_url
    text id_document_url
    jsonb ai_flags
  }
  invitations {
    uuid id PK
    text visit_code UK
    uuid resident_id FK
    uuid visitor_id FK
    uuid room_id FK
    uuid hostel_id FK
    timestamptz visit_start
    timestamptz visit_end
    enum status
  }
  visits {
    uuid id PK
    uuid invitation_id FK
    uuid hostel_id FK
    enum status
    timestamptz checked_in_at
    timestamptz checked_out_at
  }
```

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
