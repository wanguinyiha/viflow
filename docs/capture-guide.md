# Screenshots

The pictures in [screenshots/](screenshots) are taken by a script, so they can be
renewed after a change to the design:

```bash
createdb viflow_shots
export DATABASE_URL=postgres://postgres@127.0.0.1:5432/viflow_shots
npm run db:migrate && npm run seed:demo
npm run build
ALLOW_SEED=true AUTH_URL=http://localhost:3100 npx next start -p 3100   # leave running

BASE_URL=http://localhost:3100 node scripts/screenshots.mjs             # second terminal
```

**It replaces all data of that server with demo data.** The people are invented, and
the face and the ID card are drawings.

The home page shows nine of them. The script copies those to `public/screenshots`.

| Picture | Shows |
|---|---|
| `landing` | Public home page |
| `resident-dashboard`, `resident-dashboard-phone` | Expected visitors, live |
| `resident-invite`, `resident-share-phone` | Inviting somebody and sharing the code |
| `visitor-photos-phone` | Photo guide and the check for blur and light |
| `visitor-pass-phone`, `visitor-dashboard` | The visitor's pass |
| `guard-verify`, `guard-verify-phone` | Face and ID next to each other |
| `guard-offline-phone` | The same code without a connection |
| `admin-dashboard`, `admin-dashboard-phone` | Who is inside now |
| `admin-rooms`, `admin-audit` | Rooms, each let to one student, and the audit log |

## Before publishing

- Only demo data is visible.
- Every picture is smaller than 400 KB.
- Each picture has a description for people who cannot see it.
