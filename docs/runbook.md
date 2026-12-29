# Runbook

How to put ViFlow online, keep it running, and recover when something breaks.

ViFlow is not online yet. The steps marked **rehearsed** were carried out on
29 December 2026 on a local computer; the steps on Render itself were not.

## What it needs

| Part | Why |
| --- | --- |
| One container ([Dockerfile](../Dockerfile)) that keeps running | It reports late couriers and deletes old photos by itself every few minutes, which "serverless" hosting does not allow |
| PostgreSQL 16 or newer | All data |
| A private disk at `/app/uploads` | Photos of visitors and their IDs. They are never public |
| HTTPS | Phones allow offline use only on a secure address |
| A mail account (SMTP) | Invitations, email confirmation, password resets |

Photos live on one disk, so there is one server, and a deployment interrupts the
service for a moment. Guards can keep working through that with their offline
list. More than one server would need shared file storage first.

## First deployment on Render

[render.yaml](../render.yaml) describes the app, the database and the disk. These are
paid plans: check the current prices before you start.

1. Make the keys for the guards' offline list: `npm run key:generate`. Keep the private key safe.
2. In Render choose **New → Blueprint** and this repository. Fill in the settings it asks for:
   `AUTH_URL` is the public `https://` address.
3. Render builds the image, runs the migrations and waits for `/api/health`.
4. Read the first lines of the log. Every line with `[config]` names a setting to correct,
   for example `Photos cannot be saved` when the disk is not writable.
5. Create the first administrator, then log in and add rooms and guards:
   see "First administrator" below.
6. Check the visitor's address: register a test visitor and compare
   `select ip_address from consents order by granted_at desc limit 1` with your own address. If
   it is an address of the hosting company, set `TRUSTED_PROXY_COUNT` one higher. Login
   limits count by this address, so a wrong value could lock everyone out together.
7. In the service settings, deploy only after the GitHub checks pass.

Any other host that runs a container with a disk works the same way: run
`node scripts/migrate.ts` in the image before each new version starts.

### First administrator

Nobody can sign up as an administrator. Sign up as a visitor, then run this once on the database,
with your own values:

```sql
insert into hostels (name, slug) values ('My Hostel', 'my-hostel');
update profiles set role = 'admin', hostel_id = (select id from hostels where slug = 'my-hostel')
where email = 'you@example.com';
```

Log out and in again afterwards.

### Staging

Use the same blueprint a second time with another name, branch and database, and only demo
data (`npm run seed:demo` with its `DATABASE_URL`). Never copy real visitors to it.

## Watching it

- **Is it up?** Let an uptime service call `/api/health` every minute. It also checks the database.
- **What broke?** Errors are in the log. Set `ERROR_WEBHOOK_URL` to a Slack or Discord webhook to
  get a short message as well: at most one every ten minutes per kind of error, without any
  visitor details.

## Going back to the previous version

Migrations only add things, so the previous version works on the new database. Redeploy the
previous version in the host's dashboard; do not undo the migration. The one exception is
`0013_rental_rooms`, which removes columns; it was made before ViFlow was ever online.

**Rehearsed:** the version from before migration `0012` ran on a database that already had it. The
browser tests for registering, inviting, looking up a code and working offline all passed.

A migration that removes or renames something must therefore wait one release: first stop using
the column, and remove it in the next version.

## Backups

Render keeps its own backups of the database and disk, depending on the plan. Make a second copy
somewhere else as well:

```bash
npm run db:backup                 # writes backups/viflow-<time>/
```

It needs `pg_dump` of the same or a newer version than the database, and it has to run where the
photos are. The copy has a checksum of every file.

A backup holds ID photos. Store it encrypted, and delete copies after 30 days: otherwise photos
that the system deleted on time would live on in them.

### Restoring

```bash
createdb viflow_restored
DATABASE_URL=postgres://…/viflow_restored node scripts/restore.mjs backups/viflow-<time>
DATABASE_URL=postgres://…/viflow_restored npm run db:migrate
```

Then point the app's `DATABASE_URL` to the restored database and check a visitor, a photo and the
audit log. The script refuses a damaged backup and a database that is not empty, so it cannot
overwrite anything.

**Rehearsed** with 6,510 people, 56,100 visits, 102,502 audit entries and 41 photos: the backup took
13 seconds and the restore 16. Every table had the same number of rows and every photo was
identical. A changed photo and a used database were both refused.

## When something is wrong

| What you see | Do this |
| --- | --- |
| `/api/health` gives 503 | The database cannot be reached: look at its status and at `DATABASE_URL` |
| Every page gives 500 after a deployment | Read `The server cannot start` in the log; it names the missing setting |
| Guards see "Offline list … not genuine" | The signing keys changed. Connect each device once to get a new list |
| Nobody can log in, "too many attempts" | `TRUSTED_PROXY_COUNT` is probably wrong, see step 6 above |
| No emails arrive | Look for `Sending the … email` in the log. The password of the mail account may have changed |
| A signing key or secret leaked | Make new ones. A new `AUTH_SECRET` logs everyone out |
| An ID photo may have been seen by the wrong person | Search the audit log for "document viewed" to see who opened it and when, then follow the data protection rules for reporting it |
