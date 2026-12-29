# Decision records

The choices that shaped ViFlow, what they cost, and when to reconsider them. Why
each library was chosen is in [tools.md](tools.md).

## 1. One database for all hostels, with a hostel on every row

**Situation.** Several hostels use one installation and must not see each other.

**Decision.** Shared tables. Queries are limited to the caller's hostel by
helpers that match nothing when the hostel is missing.

**Cost.** One forgotten filter would leak data. Tests therefore call the routes as
people from two hostels, and every route with every role.

**Reconsider** when a customer needs its own database by contract.

## 2. Plain PostgreSQL instead of Supabase

**Situation.** The first version used Supabase for login, storage and access rules.

**Decision.** PostgreSQL with Drizzle, Auth.js, and files on a private disk, so
the app runs anywhere and the rules are in code that tests can reach.

**Cost.** Login limits, file access and backups are now this project's own work.

## 3. A signed list for working offline

**Situation.** The connection at a gate fails, and visitors still arrive.

**Decision.** The guard's phone downloads a list of the codes for the next two
days, signed by the server, and checks the signature itself. Check-ins wait on the phone, and are sent
in order later.

**Cost.** The list can be out of date, so its age is shown and it stops working
after a day. The server may refuse an entry that already happened; admins are
then alerted.

**Rejected.** Trusting an unsigned copy, which anyone could edit. Signed QR codes
for each visitor cannot be cancelled and need a camera.

## 4. The computer reads the ID, a person decides

**Situation.** Reading an ID photo automatically goes wrong often: bad light,
worn cards, unusual layouts.

**Decision.** The reading runs on our own server and is only a hint, with a
confidence score and warnings. It never refuses a visitor. The guard compares the
person with the two photos.

**Cost.** Less automatic, and the accuracy on real IDs has not been measured.

**Rejected.** Cloud services, because ID photos would leave the server, and
automatic face comparison, because it means handling biometric data.

## 5. Read the account again for every request

**Situation.** A signed cookie stays valid until it expires, also for a guard who
was dismissed this morning.

**Decision.** The cookie says only who somebody is. Role, hostel and deactivation
come from the database each time.

**Cost.** One small query per request. In the [load test](../tests/load/README.md) this
was not the bottleneck.

## 6. Login limits in PostgreSQL, not Redis

**Decision.** One table, counted with a single statement that is safe when many
attempts arrive together.

**Cost.** A write for each attempt, on a few rarely used routes.

**Reconsider** when limits are needed on busy routes.

## 7. Background work inside the server

**Situation.** Couriers who stay too long must be reported and old photos deleted.

**Decision.** Timers inside the running server. Each step can safely be repeated,
so a second server or a restart does no harm.

**Cost.** Needs a server that keeps running, which rules out serverless hosting.

**Reconsider** when jobs become slow or must be retried, such as sending many emails.

## 8. Photos on a private disk

**Decision.** Files on one disk, served only through a route that checks who asks.

**Cost.** One server, and a short interruption at each update.

**Reconsider** when a second server is needed: move them to private object storage.
Only [lib/storage.ts](../lib/storage.ts), the backup scripts and the runbook would change.

## 9. Visitors are recorded, residents are not

**Situation.** The residents are university students who each rent a room. An earlier
version had a roll call, a curfew and alerts about visitors who stayed late.

**Decision.** Those are gone. The app answers who came in, to whom, and who is inside
now. It does not follow whether residents are at home or how long their guests stay.

**Cost.** There is no list of everybody for an evacuation, and a visit that a guard
forgets to close stays open until somebody notices.
