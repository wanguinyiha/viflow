# Interview Q&A — ViFlow design decisions

Questions this project naturally invites, with the answers I'd give (each one
is grounded in the actual code).

## Data & backend

**Q: Why Drizzle over Prisma?**
SQL-first. Migrations are readable `.sql` files, queries compile to exactly
the SQL you expect (no surprise N+1s or lazy loads), and row types are
inferred from one schema source. Prisma's generated client and heavier
runtime bought nothing here — we needed precise control over tenant-scoped
queries and transactional lifecycle writes.

**Q: How does multi-tenancy work?**
Shared schema, row-level scoping. `hostels` is the tenant root; `profiles`,
`rooms`, `invitations`, and `visits` all carry `hostel_id`, and every
tenant-facing query filters by the caller's hostel. Schema-per-tenant was
rejected: migration and pool complexity without real isolation gains at this
scale. Role checks are separate from tenancy — `requireUser(["admin"])` gates
*who*, tenancy filters *which rows*.

**Q: What happens when two guards check in the same visitor concurrently?**
Exactly one succeeds. `lib/visit-rules.ts` reads the visit with `FOR UPDATE`
inside the transaction and only then checks the transition, so the second
request waits, sees `checked_in`, and is refused. An earlier version checked
the status before the transaction, and a test with parallel requests showed
both could pass. The four-visitor limit uses the same idea with a per-resident
advisory lock, because there is no single row to lock for a count. Locks are
always taken in the order resident, invitation, visit, to avoid deadlocks.

## Auth

**Q: JWT sessions — how do you handle revocation / role changes?**
The JWT proves identity only. Every request re-reads the profile row: the
dashboard layouts use it for page-level role redirects, and `requireUser()` uses it for
API role gates. A demoted admin loses access on their next request — no token
invalidation needed. The trade-off (a DB read per authorized request) is
deliberate: it's one indexed lookup, and it buys immediate correctness.

**Q: Why not sessions in the database?**
A session table adds a read (and expiry maintenance) to every request to
answer a question we don't ask: "does this session exist?" The cookie already
answers that cryptographically; freshness only matters for *authorization*,
which we get from the profile read.

## Offline

**Q: Walk me through offline verification.**
While online, the guard's PWA downloads an `AccessSnapshot`: every
code that is valid now or in the next two days, with its own start and end. The server signs a canonical
JSON serialization with an Ed25519 private key (`lib/access-code.ts`).
Offline, the browser verifies the signature with WebCrypto against the public
key, then resolves the typed code and checks per-entry expiry. No server, no
camera, no QR — a guard can type `VF-K7M2Q` from a piece of paper.

**Q: What stops a guard from forging a snapshot?**
The signature. Any added, removed, or edited field breaks the canonical
serialization's signature. The private key never leaves the server; the
browser only ever holds the public key.

**Q: How fresh is offline data?**
Bounded by design: each entry expires individually, and the snapshot carries
`issued_at`. The guard sees the age of the list, is warned after an hour, and
can let nobody in on it after a day. The trade-off: an invitation cancelled
after the last download can still be accepted offline until then.

**Q: What about check-ins made while offline?**
They wait in the browser and are sent in order when the connection returns. The
server judges each one by the rules of the moment it happened, recognises
repeats, and alerts the admins about anything it cannot save. The device sends
how long ago it happened instead of a time, so a wrong clock does no harm.

**Q: Why not QR codes?**
Typable short codes + signatures cover the same ground with fewer
assumptions: no camera permission, no scanning UX in bright sunlight, and the
"display medium" becomes irrelevant — a photo of a whiteboard works. QR
survives only on the visitor's pass, where it repeats the same code.

## OCR & privacy

**Q: Why local OCR instead of a cloud vision API?**
ID documents are the most sensitive artifact the app touches. Keeping
tesseract.js on the server means they never traverse the network, there's no
per-image cost, and no third-party availability dependency. The accuracy cost
is handled in the *product* design: OCR output is advisory — extracted number,
confidence, and flags (`id_mismatch`, `low_confidence`) — and a human
approves. The machine never auto-rejects a visitor.

**Q: What if OCR fails entirely?**
Registration still succeeds. The row gets an `ocr_failed` flag and lands in
the manual-review queue. Availability of the signup flow outranks completeness
of the extracted data.

## Security

**Q: Where's rate limiting implemented, and what's its weakness?**
`lib/limit-by-address.ts` + `lib/rate-limit.ts`: fixed-window counters per address and route,
kept in Postgres with one atomic upsert, checked first in each of those routes (429 +
`Retry-After`). The first version was in memory and read the first
`X-Forwarded-For` entry, which the caller writes themselves, so it could be
bypassed by changing a header. Now the address is counted from the end of the
header, where our own proxy writes. Wrong passwords are also counted per
account, which stops an attacker with many addresses. The weaknesses left: fixed
windows allow a double burst around the boundary, the app must stand behind a
proxy, and someone can use up an account's 20 attempts on purpose. The owner can
then still get in by resetting the password.

**Q: How do you handle privacy/GDPR-style consent?**
Versioned policy (`POLICY_VERSION` in `lib/policy.ts`); signup is refused
without acceptance; `consents` records who accepted which version and when;
users can withdraw via `POST /api/me/consent`, and the privacy page shows the
current version. Withdrawal is as easy as acceptance.

**Q: Are uploads safe?**
`lib/storage.ts` checks the size (5 MB) and reads the type (jpeg/png/webp) from
the file's first bytes rather than trusting the browser, then writes to a UUID
filename. The serving route (`app/api/uploads/[...path]`) only answers the
visitor the photo belongs to, admins of a hostel they were invited to, and guards
there while the visitor may enter or is inside; everyone else gets a 404. Views by
others are audited, responses are `no-store`,
and a strict UUID regex rules out path traversal.

**Q: Registration is public. What stops me editing someone else's details?**
Knowing an email address proves nothing, so an email that already has an
account can only be edited by its signed-in owner. An anonymous visitor holding
an invitation sent to that address can accept it, but the saved details stay.
Changing an ID number or photo clears the "verified" mark, because a guard
checked the old one.

## Testing & delivery

**Q: What's your testing pyramid here?**
Three layers, each earning its keep: **unit** for pure logic (state-machine
transitions, OCR parsing, rate-limit windows), **integration** for route
handlers — real Postgres, real SQL, auth mocked at the `requireUser` seam —
and **e2e** Playwright for the flows that span
UI + API + layouts (RBAC redirects, invitation lifecycle, offline snapshot,
PWA). CI runs all three on every PR against a
fresh Postgres service, with the browser tests in Chromium. Firefox, WebKit and
an iPhone profile are configured for local runs.

**Q: Why do e2e tests run with one worker?**
The suite shares one database: seeding wipes rows, and active-visit limits
are global. Parallel workers turn that into ordering races. One worker made
the suite deterministic; the runtime is acceptable because tests exercise
real flows, not sleeps.

**Q: The API returns snake_case but Drizzle gives camelCase — why not just
change one side?**
Pages were already written against snake_case JSON. `json()` in
`lib/api-response.ts` converts once, at the boundary, so both sides keep
their native conventions and the conversion lives in exactly one place.

**Q: What would you do next with more time?**
A retry queue for outbound email,
moving OCR to a queue so spikes can't touch request latency, and per-tenant
usage dashboards.
