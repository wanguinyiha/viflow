# ViFlow

[![CI](https://github.com/wanguinyiha/viflow/actions/workflows/ci.yml/badge.svg)](https://github.com/wanguinyiha/viflow/actions/workflows/ci.yml)

A visitor management system for rented university hostels. It replaces the paper
book at the gate, and keeps working when the internet does not.

## Overview

- **What it is:** a web app where residents invite visitors, and guards check them in and out.
- **Who it is for:** residents, visitors, guards and administrators of student rentals, where
  each student has their own room.
- **The problem:** a paper book is slow, easy to fill in falsely and hard to search. It cannot
  show who is inside right now.
- **Why I built it:** to practise building a complete, secure application around an everyday
  problem in student housing.

## Features

- **Invitations:** a resident invites a visitor and shares the code through WhatsApp.
- **Photo check:** the guard sees the visitor's face next to their ID.
- **Offline mode:** guards can check visit codes, and check people in and out, without a connection.
- **Live board:** the admin sees who is inside now, and can search everything that was recorded.
- **Watchlist and deliveries:** blocked visitors are stopped, and couriers get a short pass.
- **One student per room:** the database refuses a second one.
- **Privacy:** consent is recorded, and photos are deleted after a set number of days.

## Technology Stack

| Part | Technology |
|---|---|
| App | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Data | PostgreSQL, Drizzle ORM, Zod |
| Login | Auth.js |
| Reading IDs | tesseract.js, on the server |
| Tests | Vitest, Playwright, axe, k6 |
| Delivery | Docker, GitHub Actions |

## Application Screenshots

The people are invented; the face and the ID card are drawings.

**Guard:** comparing a visitor with their ID, and the same visit without a connection

<p>
  <img src="docs/screenshots/guard-verify.png" width="70%" alt="Guard page: visit code, the visitor's face next to their ID photo, and buttons to check in or deny">
  <img src="docs/screenshots/guard-offline-phone.png" width="25%" alt="The same visit found offline on a phone">
</p>

**Admin:** who is inside now

<img src="docs/screenshots/admin-dashboard.png" width="70%" alt="Admin dashboard with a live list of the visitors inside">

**Resident and visitor:** sharing an invitation, and the finished pass

<p>
  <img src="docs/screenshots/resident-share-phone.png" width="25%" alt="Resident's phone: the visit code and a button to open WhatsApp">
  <img src="docs/screenshots/visitor-pass-phone.png" width="25%" alt="Visitor pass with a QR code, the visit code, room and times">
</p>

## Getting Started

### Prerequisites

- Node.js 22 or newer
- PostgreSQL 16 or newer

### Installation

1. Download the project, install it and create a database:

   ```bash
   git clone https://github.com/wanguinyiha/viflow.git
   cd viflow
   npm ci
   cp .env.example .env
   createdb viflow
   ```

2. Fill in `.env`: the address of your database (`DATABASE_URL`), a long random
   `AUTH_SECRET`, and the two `ACCESS_CODE` keys that `npm run key:generate` prints.

3. Add the tables and demo data, and start:

   ```bash
   npm run db:migrate
   npm run seed:demo
   npm run start:prod
   ```

4. Open http://localhost:3000 and log in:

   | Role | Email | Password |
   |---|---|---|
   | Admin | `admin@viflow.com` | `admin123` |
   | Resident | `resident@viflow.com` | `resident123` |
   | Guard | `guard@viflow.com` | `guard123` |
   | Visitor | `visitor@viflow.com` | `visitor123` |

Docker, email, tests and common problems: [setup in detail](docs/setup.md).

## Project Structure

```
app/          pages and API routes
components/   parts of the pages
lib/          rules of the application: visits, access, offline codes, storage
drizzle/      database changes, in order
tests/        unit, integration, browser and load tests
docs/         architecture, decisions, security and running it
```

Good places to start: [architecture](docs/architecture.md), [decisions](docs/decisions.md) and
the [threat model](docs/threat-model.md).

## What I Learned

- **Working offline safely:** the server signs the list of visits, so a guard's device can check
  it without a connection but cannot change it.
- **Two people acting at once:** locks and database rules stop two guards from using one visit,
  or two admins from filling one room.
- **Keeping data apart:** every role and hostel sees only its own data, and tests check every
  API route with every role.
- **Handling personal data:** store little, delete it on time, and record who looked at it.
- **Testing in layers:** each kind of test finds different mistakes. All but the load test run on every change.

## Future Improvements

- A second login step for administrators
- Invitations by SMS
- A setup page for new hostels
- A trial with guards on their own phones

## Author

**Wangui** · [GitHub](https://github.com/wanguinyiha)
