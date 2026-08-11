# Instilify — Production Gap Report

**Date:** 11 August 2026
**Commit:** `aa1b11a`
**Scope:** `server/` (NestJS), repo root (Expo app), `web/` (Next.js marketing)
**Supersedes:** the 10 August edition (baseline 34/100)

## How to read this

Every claim was checked against the code, and where possible against a running
server with a real Postgres and Redis. Nothing below is marked closed because
code exists — it is marked closed because it was re-tested after the change.

Findings raised by external scans that **did not survive verification** are
recorded as dismissed rather than quietly dropped. An audit that only ever adds
findings is not being run honestly.

---

## Before / After

| | Before (10 Aug) | Now |
|---|---:|---:|
| **Overall readiness** | 34/100 | **51/100** |
| P0 open | 1 | 1 |
| P1 open | 5 | 3 |
| P2 open | 7 | 1 |
| P3 open | 3 | 1 |
| Server unit tests | 250 | **281** |
| End-to-end tests | 0 | **10** |
| Lint on server | none | **0 errors** |
| Unindexed foreign keys | 24 | **0** |
| Unbounded list queries | 8 | **0** |
| Verified database restore | never | **performed** |

The score moved because testing, database hygiene, privacy and backups moved.
It did not move further because **nothing is deployed and no real payment has
ever run** — those are the two things that dominate the remaining gap, and
neither is an engineering problem.

---

## Closed since the last report

| ID | Finding | How it was verified |
|---|---|---|
| P1-3 | No integration or E2E tests | 10 e2e tests over real HTTP + Postgres + Redis, covering the deal loop and the authorization surface. CI runs them with service containers. |
| P1-5 | No database backups | `backup.sh` / `restore.sh` written, then a dump restored into a **fresh** database: every row count matched and the ledger still summed to zero. |
| P2-1 | Oversized body → 500, reported as a server fault | Now 413 with no report. Live: 5 MB body returns "Request body is too large"; nothing reaches the reporter. |
| P2-2 | 24 foreign keys unindexed | Migration adds all 24. `pg_constraint`/`pg_index` now returns **zero** unindexed FKs. |
| P2-3 | Unbounded list queries | One `clampTake` (default 50, max 100) across contracts, disputes, escrows, invoices, plus cursor paging. Guard spec asserts the cap. |
| P2-6 | No linting on server | ESLint flat config, 0 errors, wired into CI. |
| P2-7 | No deletion, export or consent | All three built and live-verified: consent recorded at sign-up, export excludes the hash, deletion severs the session and tombstones the row. Money-safe: refused while a balance, funded escrow or open dispute exists. |
| P3-1 | Prototype keys not rejected | Middleware refuses them; live 400, normal requests unaffected. |
| P3-3 | Dead styles in contract-detail | Removed. |
| *(new)* | **Seed script had no guard** | It creates `password123` accounts; against a production URL it would have planted live credentials. Now refuses anything not local/test. Verified both directions. |

### Also fixed along the way

- **`configureApp` drift.** The e2e app was booting without the pollution guard
  and body limit that `main.ts` applies — the tested app was not the shipped
  app. Both now share one definition.
- **A dormant schema drift**: `Escrow.status` defaulted to `FUNDED` in the
  database while the schema said `PENDING_PAYMENT` — i.e. "paid for" before any
  money moved, the exact bug that column exists to prevent.
- **Payout for a walletless creator** answered 404 "Wallet not found" instead of
  "connect an account". Found by writing the e2e test.
- **Google sign-up** swallowed welcome-email failures while the password path
  logged them, hiding a broken mail service from half of new users.

---

## Still open

### P0-1 · The repository exists on one disk
Working tree in an IDE scratch directory; the only remote is a bare repo on the
same disk. A disk failure loses 66 commits and the product. A full secret scan
of the tree **and history** is clean — no `.env` has ever been tracked,
`.gitignore` covers it, `git check-ignore` confirms it, and no live-shaped key
appears in any tracked file. **Nothing blocks the push except an interactive
`gh auth login`,** which cannot be run from here.

### P1-1 · The payment provider has never been exercised
`STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are empty. Every other step of
the loop is verified end to end — a ₹20,000 escrow pays the creator exactly
1,900,000 paise, takes exactly 100,000 in fee, empties `ESCROW_HELD` to zero and
leaves the ledger summing to zero. What has never run is signature verification,
event ordering, retries and duplicate delivery — precisely the parts that cannot
be reasoned about and must be observed. **Blocked on credentials and a public
webhook URL.**

### P1-2 · No admin surface, so disputes cannot be resolved
Filing a dispute freezes the escrow. `POST /disputes/:id/resolve` is staff-only
and correctly refuses everyone else, and there is no admin application and no
seeded ADMIN. The first real dispute therefore strands a creator's money
permanently. This is a designed-in deadlock and is the largest *product* risk
that is purely engineering work.

### P1-4 · No deployment, staging, or secret management
Nothing is deployed; secrets live in a local `.env`; there is no webhook URL a
provider could reach — which is also what blocks P1-1.

### P2-5 · Dependency vulnerabilities
Server: 4 (2 high) — `js-yaml` DoS via `@nestjs/swagger`. Mobile: 22 (14 high),
**all in build tooling** reached through `expo`/`react-native` — they do not
ship in the app bundle, so the real exposure is a build machine, not a user.
Deliberately not blanket-upgraded: the Expo tree is an SDK-alignment decision,
not a patch.

### P3-2 · `web/` is one marketing route
Builds clean, serves `/`. Documented as marketing-only; the authenticated web
product does not exist.

---

## Dismissed after verification

| Claim | Verdict |
|---|---|
| `server/.env` contains a committed `JWT_SECRET` ("Urgent") | **False.** Never tracked, never in history, `git check-ignore` confirms it is ignored. |
| `@ts-ignore` in `types/validator.ts` | **False.** That file is in `web/.next/` — a generated, gitignored build artifact. There is no `@ts-ignore` in any source file. |
| SQL injection | **Not present.** `' OR 1=1--` returns 0 rows where the unfiltered call returns 6; Prisma parameterises. |
| Prototype pollution exploitable | **Not exploitable** — nothing reached `Object.prototype`, and the service allowlist meant only `title` reached the database. Hardened anyway. |
| Malformed ids cause 500s | **False.** Clean 404s. |
| `/api/metrics` publicly readable | **Dev-mode only.** The controller requires `METRICS_TOKEN` when set and fails closed in production; the earlier observation was against a dev server with neither set. |
| Silent `.catch` in logout / mark-read | **Correct as written.** Logging out on a dead network must still log you out; an offline tap must still clear the dot. Now documented rather than changed. |
| "Flaky mocks" in auth tests | **Already resolved**, and superseded by real e2e against a generated client. |

---

## Scores

| Area | Before | Now | Basis |
|---|---:|---:|---|
| Architecture | 68 | 72 | Shared `configureApp` removed a real boot-path drift |
| Backend | 66 | 74 | Same surface, now covered by e2e and lint |
| Database | 62 | 80 | Zero unindexed FKs, every list query capped, drift closed |
| Security | 71 | 78 | Pollution guard, seed guard, authz re-verified over HTTP |
| Payments | 45 | 45 | Unchanged — the provider still has not run |
| Ledger | 82 | 86 | Balance-to-zero now asserted in an automated e2e test |
| Mobile | 40 | 42 | Dead code removed; the screens themselves are unchanged |
| Web | 20 | 20 | Unchanged |
| AI | 5 | 5 | No key, no verified call path |
| Infrastructure | 12 | 28 | Backups exist and a restore was performed; still nothing deployed |
| Observability | 55 | 62 | Client errors no longer pollute the error budget |
| Testing | 38 | 68 | 281 unit + 10 e2e, lint in CI, e2e in CI |
| Scalability | 40 | 52 | Unbounded reads and missing indexes gone |
| Compliance readiness | 15 | 45 | Deletion, export, consent, data map — legal review still required |
| UX completeness | 35 | 35 | Unchanged |
| **Overall** | **34** | **51** | The loop that earns money is verified except the provider call; operating it is still mostly unbuilt |

---

## Recommended order

1. **Off-machine git remote** — minutes, and everything else is worth less without it. Needs `gh auth login`.
2. **Stripe test keys + a public webhook URL** — closes the last unverified step in the money loop.
3. **A minimal admin surface** — without it the first dispute strands real money.
4. **Staging deploy + secret store**, then wire the backup schedule and off-machine dump storage.
5. Remaining P2: dependency triage.
6. Only then: product surface, one feature at a time, API before UI.

Items 1, 2 and 4 are not engineering problems. They need an account, a
credential and a decision.

**This is not a production-complete system, and this report does not claim it
is.** One P0 and three P1s remain open.
