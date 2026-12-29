# ViFlow Test Summary

This describes the automated tests in the repository. For current results, see the
[CI runs](https://github.com/wanguinyiha/viflow/actions/workflows/ci.yml).

## What runs on every pull request

| Check | Scope |
|---|---|
| Lint and types | ESLint and strict TypeScript |
| Unit tests | `tests/unit` |
| Integration tests | `tests/integration`, against a real PostgreSQL database |
| Production build | `next build` |
| End-to-end tests | `tests/e2e`, in Chromium against the production build |
| Container | The Docker image is built, updates its database, starts and answers |

## What is covered

| Area | Examples |
|---|---|
| Access | Every API route with every role, separation between hostels, deactivated accounts, sessions ended by a password reset |
| Accounts | Email confirmation, password reset, limits on login attempts, approval of new residents |
| Visits | Allowed status changes, visiting times, the limit of four visitors, two requests at the same moment |
| Gate | Lookup by code, comparing photos, offline check-in and check-out, watchlist, deliveries |
| Rooms | One student per room, also when two admins act at the same moment |
| Personal data | Who can see which details, ID photo access, withdrawal, deletion after the set period |
| Operation | Settings checked at start, error messages without personal data; backup and restore were rehearsed by hand, see the [runbook](runbook.md) |
| Failures | Pages show an error instead of an empty list, for example |

## What is not covered

- **Load on a hosted server.** The load test ran on one laptop only, by hand. See
  [the results](../tests/load/README.md).
- **Firefox, Safari and phones.** The Playwright profiles exist but do not run in CI.
- **A real phone.** The lookup was timed on a simulated one:
  [the results](../tests/load/README.md#one-guard-with-a-phone).
- **Real email.** Tests replace the mail server.
- **ID photo reading on real documents.** Its accuracy has not been measured.
- **Accessibility with real assistive technology.** Automated checks (axe, WCAG A and AA)
  open every page of every role in light and dark mode, but nobody has tried the
  application with a screen reader yet.
- **Independent security testing.** None has been done.
- **Manual test cycle.** The cases in [test-cases.md](test-cases.md) have not been
  carried out, see [test-execution.md](test-execution.md).

## Readiness

The main flows are tested automatically and suitable for a demonstration. Before
real visitor data is used, the application still needs a trial with guards on their own devices, and a legal review of the privacy policy.
