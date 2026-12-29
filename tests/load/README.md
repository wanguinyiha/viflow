# Load test

`gate.js` imitates a busy gate with [k6](https://k6.io): visitors are looked up by
code, let in and checked out, while other guards open their dashboard and refresh
the offline list. `prepare.mts` fills a separate database first: 50,000 earlier
visits, 100 people inside and 6,000 expected today, for 500 residents.

## Run it

Use a separate database whose name ends in `_load`. Everything in it is replaced,
so `prepare.mts` refuses any other name.

```bash
createdb viflow_load
export DATABASE_URL=postgres://postgres@127.0.0.1:5432/viflow_load
npm run db:migrate
npm run build
npx next start -p 3100              # leave this running

node tests/load/prepare.mts         # in a second terminal, before every run
k6 run -e RATE=20 tests/load/gate.js
```

`RATE` is the number of visitors per second and `SECONDS` the length (40). The run
fails when more than 1% of the checks fail or the times pass the limits at the top
of `gate.js`.

## Results of 28 December 2026

One laptop ran everything at once: the app, PostgreSQL 18 and k6 (Intel i7-1185G7,
16 GB, Windows 11, Node 22). Each run took 25 to 30 seconds. Times are in
milliseconds: the middle value / 95% are faster than this.

| Visitors per second | Lookup | Check-in | Check-out | Guard dashboard | Failed |
|---|---|---|---|---|---|
| 20 | 12 / 20 | 13 / 22 | 8 / 12 | 17 / 32 | 0 |
| 40 | 13 / 257 | 15 / 381 | 10 / 257 | 21 / 212 | 0 |
| 60 | 1450 / 1590 | 1080 / 1220 | 828 / 955 | 574 / 680 | 0, but not keeping up |

So this setup handles 40 visitors per second and is overloaded at 60. A single
gate sees a few per minute.

The test also found two slow spots. The dashboard read the whole visit history to
show today's numbers, and the offline list prepared every watchlist name again
for every visitor. Before and after fixing them, in alternating runs at 20
visitors per second:

| | Before | After |
|---|---|---|
| Guard dashboard, middle value | 52 to 53 | 16 to 17 |
| Offline list, middle value | 197 | 113 to 126 |

Lookups, check-ins and check-outs did not change.

These are not figures for a hosted server: the network is missing, and short runs
say nothing about problems that build up over hours.

## One guard with a phone

`guard-phone.mjs` measures what a guard waits for: from pressing Verify until the
visitor's details, and then both photos, are on the screen. It imitates a phone in
Chromium with a processor four times slower than the laptop's. Use the same
database and server as above, and run it in the same folder as the server:

```bash
node tests/load/guard-phone.mjs
```

Measured on 29 December 2026 with 20 lookups on each network, a selfie of 70 KB and
an ID photo of 295 KB. Middle value / slowest:

| Network | Details | Both photos |
|---|---|---|
| Slow 4G (1.6 Mbit/s, 150 ms delay) | 0.3 / 0.6 s | 2.4 / 2.7 s |
| 4G (9 Mbit/s, 60 ms delay) | 0.2 / 0.3 s | 0.7 / 0.8 s |

The goal was 3 seconds. Typing the code is not included, and no real phone was used.
