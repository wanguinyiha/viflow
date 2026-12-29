# Threat model

What ViFlow protects, from whom, and what is still open. Written by the
developer; no outside party has tested the security.

## What is worth protecting

| What | Why it matters |
|---|---|
| Photos of visitors and their IDs, ID numbers | Usable for identity fraud, and cannot be changed after a leak |
| Who visited whom, and when | Private, and dangerous in the hands of a stalker |
| Who may enter | A wrong answer lets a stranger into a building where people sleep |
| The audit log | Without it nobody can find out what went wrong |

## Where trust changes

1. **Internet → server.** Everything a browser sends is untrusted, including the
   address in `X-Forwarded-For` and the file type of an upload.
2. **Role → role.** A guard is trusted at the gate, not with residents' phone
   numbers or old ID photos.
3. **Hostel → hostel.** Hostels share one database, but must never see each other.
4. **Server → offline phone.** The guard's phone acts for a while without the server.

## Threats and answers

| Threat | Answer | Checked by |
|---|---|---|
| Guessing passwords | Limits per address and per account, at least 8 characters, bcrypt hashes, and the same answer whether or not the email exists | `rate-limit` tests |
| Continuing with a stolen session after a password reset | A reset ends every older session; roles and deactivation are read again for each request | `password-reset`, `deactivation` tests |
| Calling an API of another role | Each route names its roles, and the server reads the role from the database | `access-matrix`: every route with every role |
| Reading or changing another hostel's data | Queries are limited to the caller's hostel; no hostel means no rows | `tenancy`, `hostel-isolation` tests |
| Guessing a photo's address | Random names, no public folder, and a check of who is asking. Everybody else gets "not found" | `visitor-photos` tests |
| A guard browsing old IDs | Guards see photos only while the visitor may enter or is inside; every view is logged | `visitor-photos` tests |
| Uploading something else as a photo | Size limit, type read from the content, names chosen by the server, `nosniff` | `visitor-register` tests |
| Changing somebody else's details with their email address | Only the signed-in owner can change an existing account | `visitor-register` tests |
| Changing the offline list on the phone | It is signed with Ed25519, and the page has the key to check it. The phone cannot sign | `access-code` tests |
| Using an old offline list | Each entry has its own end; after a day nobody can be let in with it | `access-code` tests |
| Two guards using one visit at the same moment | Rows are locked before the check, so exactly one succeeds | `visit-rules` tests |
| Scripts injected into a page | React escapes text; the security policy allows only this site's own files | `security-headers` tests |

## Still open

- **Visit codes are not secret passwords.** Anyone who has seen a code can say it
  at the gate. The guard must compare the person with the photos, and offline
  there are no photos to compare.
- **Cancelled visits, offline.** A visit cancelled after the last download still
  looks valid until the list is refreshed. The guard sees the age of the list.
- **Someone who controls the guard's phone** can make the page say anything. They
  cannot create a visit on the server.
- **Photos are not encrypted by the app.** They depend on the disk encryption and
  access rules of the host. The same is true for backups.
- **The security policy allows inline scripts**, because Next.js needs them on
  pages prepared in advance.
- **Signing up shows whether an email has an account.** It says "already exists". Only
  the number of attempts is limited.
- **No second login step.** An admin's password alone opens an admin account.
- **A dishonest admin** can see everything in their own hostel. The log records
  it, but whoever has direct access to the database can change the log.
- **Locking somebody out.** Twenty wrong passwords block an account's login for up
  to 15 minutes. The owner can still get in by resetting the password.
