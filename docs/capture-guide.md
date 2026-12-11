# Screenshot & code-capture guide

One sitting, after the repo is public and the README is final. Output goes to
`docs/screenshots/` and feeds the 8-slide carousel in
[linkedin-carousel.md](linkedin-carousel.md).

## Pre-flight checklist (before any capture)

- [ ] Repo is **public** and the README renders cleanly on github.com
- [ ] No secrets anywhere: `git log -p | grep -iE "sk-|password|secret"` comes
      back clean; `.env` is gitignored; only `.env.example` is committed
- [ ] CI badge is green on `main` (shows in the README header)
- [ ] Local notes stripped or intentionally kept: `AGENTS.md` / `CLAUDE.md`
      are dev-tooling files — decide whether they stay (they're a plus for
      most audiences; keep them)
- [ ] Local-only clutter gone from the root: `*.log`, `eng.traineddata`,
      `tsconfig.tsbuildinfo` are gitignored — confirm with `git status`
- [ ] Dev server running with **seeded demo data** (`npm run seed:demo`) and
      the blue-white theme
- [ ] Browser: clean profile, 100% zoom, system font smoothing on, no
      bookmarks bar, light theme

## UI captures (Playwright → `docs/screenshots/`)

Run `node scripts/screenshot-ui.mjs` as a starting point (it already logs in
as admin). Capture at **1440×900**, deviceScaleFactor 2 (retina), full page
only where noted.

| File name | Page | What to show |
|-----------|------|--------------|
| `01-dashboard-admin.png` | `/dashboard/admin` | Overview cards — the "hero" shot |
| `02-register-visitor.png` | `/register` | Public self-registration with consent checkbox + ID photo field |
| `03-invitation-new.png` | `/dashboard/resident/invitations/new` | Resident inviting a visitor |
| `04-guard-verify.png` | guard verify flow | Code entry + snapshot freshness — **offline moment**: DevTools → Network → Offline, then verify |
| `05-admin-visitors.png` | `/dashboard/admin/visitors` | Visitor list with the OCR readout open (extracted ID + flags) |
| `06-pwa-install.png` | any dashboard | Install prompt / installed app (use Chrome's install bubble) |
| `07-offline-page.png` | `/offline` | Offline fallback (Network → Offline, reload) |
| `08-privacy-consent.png` | `/privacy` | Privacy page showing the policy version |

Naming: `NN-kebab-topic.png`, zero-padded, sorted order = slide order.

## Code captures

Two accepted tools — pick one and stay consistent:

**CodeSnap (VS Code)** — highlight the range in the file, `Cmd/Ctrl+Shift+P`
→ CodeSnap → select → export.

- Theme: **Dark Plus** (or One Dark), font **JetBrains Mono 14px**,
  line-height 1.5, padding 24px, **no** filename header for carousel shots
  (filename goes in the slide caption instead), rounded corners 8px.

**Carbon** (carbon.now.sh) — for anything CodeSnap can't frame.

- Theme: **Night Owl**, font **Fira Code 14.5px**, watermark off, dark
  background `#011627`, line numbers on, export at 2×.

| File name | Capture this range | Slide |
|-----------|--------------------|-------|
| `code-state-machine.png` | `lib/state-machine.ts:11-32` — both transition tables | 3 |
| `code-access-sign.png` | `lib/access-code.ts:80-95` — `signSnapshot()` | 4 |
| `code-proxy-ratelimit.png` | `proxy.ts:9-24` + `proxy.ts:95-113` — rules + role guard | 5 |
| `code-ocr-flags.png` | `lib/ocr.ts:26-58` — `buildOcrResult()` flag logic | 6 |
| `code-ci.png` | `.github/workflows/ci.yml:1-20` — workflow header + quality job | 7 |
| `code-consent.png` | `lib/consent.ts:17-40` — `recordConsent()` | 8 |

If line numbers drift after edits, jump to the symbol (`signSnapshot`,
`buildOcrResult`, …) — the ranges above were accurate at capture time.

## Shot composition rules

- One idea per slide; code shots cropped to the range, never full files
- UI shots: crop to the relevant panel when the page is busy; full-page for
  the hero (slide 1)
- No personal data in UI shots — use the demo seed accounts only
- Consistent background: the app's paper `#F6F9FE` behind UI shots, carbon
  dark behind code shots — alternate so the carousel has rhythm

## Post-capture

- [ ] Images committed under `docs/screenshots/` (PNG, < 400 KB each —
      compress with `npx sharp-cli` or TinyPNG if needed)
- [ ] README screenshots section updated to embed 01 + 04
- [ ] Carousel assembled per [linkedin-carousel.md](linkedin-carousel.md)
- [ ] Final push to `main` with CI green **before** the post goes out
