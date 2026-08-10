# Instilify — Production Gap Report

**Date:** 10 August 2026
**Commit audited:** `2e327d3`
**Scope:** `server/` (NestJS), repo root (Expo app), `web/` (Next.js marketing)

## How this audit was run, and what that means for the findings

Every claim below was checked against the code at the commit above, and where
possible against a **running server with a real Postgres and Redis**. Findings
that could only be reasoned about statically are marked *unverified*.

Three claims were investigated and **dismissed as false positives** rather than
reported, which is worth stating because audits that only ever add findings are
not being run honestly:

- **SQL injection** — `?q=' OR 1=1--` against creator search returned 0 rows
  where the unfiltered call returns 6. Prisma parameterises; the string was
  matched literally.
- **Prototype pollution** — posting `__proto__` and `constructor` to campaign
  create returned 201, but the stored row has `polluted: null` and `y: null`.
  The payload was never merged into `Object.prototype`, and the service
  whitelist meant only `title` reached the database.
- **Malformed ids** — `/campaigns/not-a-uuid` and `/users/not-a-uuid` both
  return a clean 404, not a 500.

**Caveat on scope.** This codebase has been under active repair. Much of what an
audit of the same repo a week ago would have found — the escrow money path,
object-level authorization, session handling, unit conversion — has been fixed
and live-verified since. Those are not re-listed as open. What follows is what
is **still true today**.

---

## Executive summary

The **money path is correct and verified end to end** except for the one step
that needs a payment provider credential. The **authorization surface is
closed** on every route that was tested. What is missing is not correctness in
the core loop — it is everything around it: no linting, no integration tests, no
deployment, no admin surface, no backups, and roughly seventy screens that are
still static.

The single largest risk is not in the code. **The repository exists only on one
machine** — working copy in an IDE scratch directory, backup in a bare repo on
the same disk. One disk failure loses the entire product.

**Production readiness: 34/100.** The loop that earns money works; almost
nothing required to *operate* it exists.

---

## P0 — Critical

### P0-1 · Single point of failure: the repository exists on one disk
- **Category:** Infrastructure / business continuity
- **Component:** repo
- **Problem:** Working tree is `~/.gemini/antigravity-ide/scratch/instilify-app`.
  The only remote is `~/Projects/instilify-backup.git` — same machine, same disk.
- **Why it matters:** A disk failure, an IDE cleaning its scratch directory, or
  an accidental `rm` destroys 55 commits and the entire product. This has
  already had a near miss: the Postgres volume was lost during this session and
  the dev database had to be rebuilt from migrations and seed.
- **Expected:** An off-machine remote.
- **Fix:** `gh auth login`, then a **private** GitHub repo. A secret scan was
  run against the full tree and history — no `.env` has ever been committed,
  `.gitignore` covers `.env` and `.env.*`, and no live-shaped key
  (`sk_live`, `sk_test_…`, `whsec_…`, `AIza…`, PEM blocks) appears in any
  tracked file. Nothing blocks the push.
- **Complexity:** Minutes. **Blocked on:** an interactive GitHub login.

---

## P1 — High

### P1-1 · The payment provider has never been exercised
- **Category:** Payments · **Component:** `server/src/payments`, `wallet.service.ts`
- **Problem:** `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are empty. The
  chain `PaymentIntent → webhook → FUNDED → release → payout` has never run
  against a real provider.
- **What *has* been verified:** every other step, on a live server — campaign
  create → publish → apply → accept (slot claimed) → fund → partial release →
  full release. A ₹20,000 escrow paid the creator exactly 1,900,000 paise, took
  exactly 100,000 in fee, emptied `ESCROW_HELD` for that escrow to zero, and
  left the ledger summing to zero. The webhook's *effect* was applied directly
  because there is no key to receive a real one.
- **Why it matters:** Signature verification, event ordering, retries and
  duplicate delivery are exactly the parts that cannot be reasoned about — they
  have to be observed.
- **Fix:** Stripe test keys plus a public webhook URL. **Blocked on:** credentials.

### P1-2 · No admin surface, so disputes cannot actually be resolved
- **Category:** Product / payments · **Component:** `server/src/disputes`
- **Problem:** `POST /disputes/:id/resolve` is staff-only and correctly refuses
  everyone else. There is no admin application, and the seed contains no
  ADMIN account.
- **Why it matters:** Filing a dispute **freezes the escrow**. With no way to
  resolve one, the first real dispute strands a creator's money permanently.
  This is a designed-in deadlock, not a bug in the code.
- **Reproduce:** File a dispute; the escrow moves to `DISPUTED` and
  `releaseEscrow` refuses. Only a staff role can clear it.
- **Fix:** An admin surface, even a minimal one. **Complexity:** Medium.

### P1-3 · No integration or end-to-end tests
- **Category:** Testing · **Component:** CI, `server/`
- **Problem:** 250 server tests and 45 mobile tests, all unit tests with Prisma
  stubbed. CI runs typecheck, unit tests and build. Nothing exercises a real
  database, a real HTTP request, or a real socket.
- **Why it matters:** This is not theoretical. **`POST /wallet/payout` was
  deleted from the controller during this session and every one of the 250
  tests still passed** — the service specs call `requestPayout` directly and
  never touch routing. The app lost the ability to withdraw and only a request
  against a running server revealed it. A route-table spec was added afterwards,
  which pins that one controller and nothing else.
- **Fix:** A small e2e suite against a throwaway Postgres, covering the deal
  loop. **Complexity:** Medium.

### P1-4 · No deployment, staging, or secret management
- **Category:** Infrastructure
- **Problem:** Nothing is deployed. No staging environment. Secrets live in a
  local `.env`. There is no webhook URL a provider could reach, which is also
  what blocks P1-1.
- **Fix:** One managed host and a secret store. **Complexity:** Medium.

### P1-5 · No database backups
- **Category:** Infrastructure / data
- **Problem:** No backup configuration, no restore procedure, no test of either.
- **Why it matters:** The dev volume was lost once already this session. In
  production that is the ledger.
- **Note:** Per the audit brief, backups are not claimed to work until a restore
  has been performed. None has.

---

## P2 — Medium

### P2-1 · Oversized request bodies return 500 and are reported as server faults
- **Component:** `server/src/observability/all-exceptions.filter.ts:63`
- **Problem:** Express's body parser throws `PayloadTooLargeError`, which is not
  a Nest `HttpException`. The global filter therefore falls through to its
  generic branch: HTTP 500, body `{"message":"Something went wrong on our end"}`,
  and `report: status >= 500` sends it to error monitoring.
- **Reproduce:** `POST /api/campaigns/:id/apply` with a 5 MB JSON body → 500.
  Confirmed in the log: `PayloadTooLargeError: request entity too large`.
- **Why it matters:** The 100 kb default limit *is* enforced, so this is not a
  denial-of-service. It is an observability problem: any client sending a large
  body manufactures server-fault alerts and burns the error budget. It also
  tells the caller nothing useful.
- **Expected:** 413 with a clear message, not reported as a server fault.
- **Fix:** Map `PayloadTooLargeError` in the filter; set an explicit limit.
- **Complexity:** Low.

### P2-2 · 24 foreign-key columns have no index
- **Component:** database
- **Problem:** Verified against `pg_constraint`/`pg_index`. Includes columns on
  live query paths: `Dispute.escrowId`, `Dispute.filedBy`, `Dispute.against`,
  `Withdrawal.walletId`, `Invoice.campaignId`, `Escrow.milestoneId`.
- **Why it matters:** `disputes.file()` does `findFirst({ where: { escrowId } })`
  and `findAll` filters on `filedBy`/`against` — sequential scans today, and
  cascade deletes scan too. Invisible at seed scale, not at ten thousand rows.
- **Fix:** Add `@@index` for each and migrate. **Complexity:** Low.

### P2-3 · Unbounded queries
- **Component:** multiple services
- **Problem:** `findMany` with no `take`: `contracts.findAll`,
  `disputes.findAll`, `wallet.listEscrows`, `audit.history`,
  `ledger.statement` caller path, `analytics` transaction scan,
  `chat.getOtherUsers`, `invoices.findAll`.
- **Note:** Four of these were written during this session's repairs. They are
  fine at current volume and become a problem at the first heavy account.
- **Fix:** Cursor pagination with a default cap. **Complexity:** Low–Medium.

### P2-4 · `/api/metrics` is unauthenticated
- **Component:** `server/src/observability/metrics.controller.ts`
- **Problem:** Returns ~10 KB of Prometheus output to any caller, including
  every route template and request volume.
- **Why it matters:** Hands over the complete API surface and traffic shape
  without an account. Modest on its own; free reconnaissance.
- **Fix:** Bind to an internal interface or require a scrape token.

### P2-5 · Dependency vulnerabilities
- **Component:** both projects
- **Server:** 4 (2 high, 2 moderate) — `js-yaml` DoS via `@nestjs/swagger`.
- **Mobile:** 22 (14 high, 8 moderate) — all in build tooling reached through
  `expo`/`react-native`: `@expo/cli`, `metro`, `image-size`,
  `@react-native/community-cli-plugin`. **These do not ship in the app bundle.**
- **Why it matters:** Real but lower than the raw counts suggest; the mobile
  ones are a build-machine exposure, not a user-facing one.
- **Fix:** `npm audit fix` for the non-breaking set; treat the Expo tree as an
  SDK-upgrade decision, not a patch. **Do not blanket-upgrade.**

### P2-6 · No linting on server or mobile
- **Problem:** Neither `package.json` defines a `lint` script; only `web/` does.
  CI therefore cannot lint the two codebases that matter.
- **Fix:** ESLint config plus a CI step. **Complexity:** Low.

### P2-7 · No account deletion, data export, or consent records
- **Category:** Compliance
- **Problem:** `User.deletedAt` exists and the JWT strategy honours it — a
  soft-deleted account's sessions are refused, verified live. But nothing sets
  it: there is no delete endpoint, no export, no consent capture.
- **Why it matters:** Required for app-store review and for Indian data
  protection obligations. **This needs professional legal review; the presence
  of a column is not compliance.**

---

## P3 — Low

- **P3-1** `__proto__` and `constructor` are not rejected by
  `forbidNonWhitelisted` although `brandId` is. Not exploitable (verified) —
  inconsistent, worth tightening.
- **P3-2** `web/` builds and serves exactly one route. It is a marketing page
  and is documented as such; the store buttons remain `PUBLISHED=false`.
- **P3-3** Dead styles left in `contract-detail.tsx` after the milestone section
  was removed.

---

## Missing features (no backend exists)

CRM (contacts, deals, activities) · calendar · media kit · bio link · tax centre
· referrals · subscription billing · badges · saved reports · portfolio ·
automations · data export · admin panel · team/agency surface · passkeys · 2FA ·
email verification · AI features (need `OPENAI_API_KEY`) · push delivery
(`expo-notifications` is not installed; EAS `projectId` is unset).

Roughly **seventy screens** remain static because of the above. These are not
defects to fix — they are features to build, each needing an API first.

## Not implemented despite being named in planning docs

**Cashfree.** Zero code. The payment layer is Stripe-only behind a
`PaymentProvider` interface, which is what makes a second adapter feasible — but
no Cashfree order creation, webhook verification, payout or reconciliation
exists. Any statement that India payments are supported is false today.

---

## Scores

| Area | Score | Basis |
|---|---:|---|
| Architecture | 68 | Provider interface, double-entry ledger, state machines are sound; no service boundaries needed yet |
| Backend | 66 | Correct and tested where it exists; large surface simply absent |
| Database | 62 | Schema is strong; 24 unindexed FKs, unbounded reads |
| Security | 71 | Authz closed and verified; no MFA, no admin, metrics open |
| Payments | 45 | Logic verified end to end; provider never exercised |
| Ledger | 82 | Double-entry, idempotent, balances to zero under live test |
| Mobile | 40 | Money and deal-loop screens real; ~70 still static |
| Web | 20 | One marketing route |
| AI | 5 | No key, no verified call path |
| Infrastructure | 12 | Nothing deployed, no backups, one disk |
| Observability | 55 | Structured logs, request ids, metrics, Sentry adapter; no tracing, no alerts |
| Testing | 38 | 295 unit tests, zero integration or e2e |
| Scalability | 40 | Stateless API, but in-memory socket presence and unbounded queries |
| Compliance readiness | 15 | No deletion, export or consent |
| UX completeness | 35 | Core journeys work; most of the app is scaffolding |
| **Overall** | **34** | The earning loop works. Almost nothing needed to operate it exists. |

---

## Recommended order

1. **Off-machine git remote.** Minutes, and everything else is worthless without it.
2. **Stripe test keys + public webhook URL** — closes the one unverified step in the money loop.
3. **Minimal admin surface** — without it, the first dispute strands real money.
4. **e2e suite over the deal loop** against a throwaway Postgres.
5. **Staging deploy + secret store + database backups, with a tested restore.**
6. P2 cleanups: payload filter, FK indexes, query caps, metrics auth, lint.
7. Only then: pick screens one at a time, API first.

Items 1, 2 and 5 are not engineering problems. They need an account, a
credential and a decision.
