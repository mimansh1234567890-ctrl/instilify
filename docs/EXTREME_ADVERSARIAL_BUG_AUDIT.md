# Instilify — adversarial bug audit

**Date:** 17 September 2026 · **Branch:** `org-roles-and-reliability` · **Commits:** `58e8954`…`cf7824a` (13)

## Executive summary

Twenty-five confirmed defects. Twenty-three are fixed with a regression test
each; two are recorded and deliberately left, because neither has a consequence
worth the lock it would take. Two of the twenty-five could take the API process
down from a single authenticated request. One is a money-integrity defect: a
dispute resolved twice at the same moment credited the ledger once and the wallet
cache twice. One is a flaw in the ledger itself — its duplicate-posting recovery
has never worked inside a transaction, which is eleven of its fourteen call
sites.

The dominant shape, by a wide margin, is **read, then write, with nothing in
between**: a status or a count read outside a transaction and then acted on
unconditionally. Eight of the twenty-five are that. The second shape is **a
client number reaching a sink that assumes it is sane** — `BigInt()`, a Prisma
`skip`, a `Date`, or the bound of a loop. Ten of those.

Nothing here required a redesign. Every fix is a conditional claim, a constraint,
a lock, or a DTO — mechanisms this codebase already uses elsewhere and mostly
documents well.

**This is not a statement that the system is production ready.** The blockers
listed at the end are unchanged and none of them is code.

## Scope

Server only, per the standing instruction: no mobile or web UI was read or
changed. Within the server: payments, escrow, ledger, wallet, payouts, refunds,
disputes, cancellations, campaigns, offers, contracts, milestones, messaging and
the socket gateway, organizations, agencies, teams, CRM, affiliate and promo
codes, conversion tracking, content and licences, seeding and shipments, files
and signed URLs, schedulers, notifications, analytics, auth, and the environment
and CI configuration.

## Methodology

Each finding was generalised into a mechanical scan before moving on, and each
scan was validated against a known-positive before its silence was believed.
That is the part worth keeping: the loop-bound detector was run against the two
bugs it was written for and caught both, so its zero on the fixed tree means
something. Where a claim could be measured it was measured against a real
Postgres rather than reasoned about — cursor duplication, partial unique
indexes, advisory locks, `timingSafeEqual` on empty buffers, and `BigInt()`
coercion were all executed, not recalled.

Type-aware lint was run as a one-off analysis over the whole tree, because the
repository's own lint is deliberately not type-aware.

## Confirmed findings

Grouped by root cause, which is how they were actually found.

### Cluster A — a read, then a write, with nothing in between

| ID | Severity | Where | What |
|---|---|---|---|
| A-1 | **P2** | `disputes.service.ts` | Two staff resolving one dispute both pass the status check and both credit `wallet.balance`; the ledger is keyed and credits once. Cache wrong by the awarded amount. A double-click is enough. |
| A-2 | **P2** | `webhooks.service.ts` | The withdrawal-failure credit-back reads status at the top and writes at the bottom. `TRANSFER_FAILED` and `TRANSFER_REJECTED` carry different event ids, so the webhook table does not collapse them. |
| A-3 | **P2** | `partnerships.service.ts` | `@@unique` includes the nullable `contentId`, so it cannot see handle-wide ad permissions. Two requests, two rows; `revoke` takes one id, so a duplicate granted row outlives the revocation. |
| A-4 | **P2** | `safety.service.ts` | "One open report at a time" was a count then a create. At 120 requests a minute the control against report-flooding was the thing enabling it. |
| A-5 | **P2** | `data-export.service.ts` | One-in-flight and five-a-day are two counts with nothing holding them; an export reads an account's tables to build a file. |
| A-6 | **P2** | `chat.service.ts` | Two people opening each other at the same moment got two conversations, and the history split — each side writing into their own thread. |
| A-7 | P3 | `tracking.service.ts` | Unique-click window; inflates a click count by one. Analytics only. |
| A-8 | P3 | `subscriptions.service.ts` | A trial can be requested twice and write two rows. `current()` takes the newest, so it buys nothing. |

A-7 and A-8 are recorded and deliberately not fixed: neither has a consequence
worth a lock on the path that sells things.

### Cluster B — a client number reaching a sink that assumes it is sane

| ID | Severity | Where | What |
|---|---|---|---|
| B-1 | **P1** | `gamification.service.ts` | `?months=` is the bound of a loop that awaits three queries per pass. `?months=100000` is 300,000 sequential queries on one held connection — pool starvation for everybody. |
| B-2 | **P1** | `analytics.service.ts` | The same parameter sizes an in-memory map. `?months=1000000000` exhausts the heap and takes the process with it. |
| B-3 | P2 | `campaigns.service.ts`, `chat.service.ts` | `?limit=` was never clamped on the page-based endpoints. `clampTake` exists to make that impossible and four endpoints bypassed it. |
| B-4 | P3 | campaigns, discover, notifications | `?page=-1` computes a negative `OFFSET`, which Postgres refuses. A 500 for the sake of a minus sign. |
| B-5 | P3 | `campaigns.service.ts` | `BigInt()` raises on anything non-integer, so `?minBudget=abc` and `?minBudget=1.5` each 500'd the marketplace's own browse endpoint. |
| B-6 | P3 | `tracking.controller.ts` | The conversion postback took an inline-typed body, so the `ValidationPipe` skipped it entirely: no whitelist, no integer check, and a negative sale accepted where the affiliate channel refuses one outright. |
| B-7 | P3 | `crm-contacts.controller.ts` | `@IsNumber()` against a `BigInt` column and an `Int` column; `closeDate` was any string at all. |
| B-8 | P3 | `seeding.controller.ts` | `declaredValueMinor` is a string that reaches `BigInt()`, checked only by `@IsString()`. |
| B-9 | P3 | `accounts.service.ts` | `Math.max(NaN, 1)` is `NaN`, so the floor on the staff search never applied. |
| B-10 | P3 | `calendar.service.ts` | An unreadable `?from=` became an invalid `Date`, which Prisma rejects rather than ignores. |

### Cluster C — the ledger

| ID | Severity | Where | What |
|---|---|---|---|
| C-1 | **P1** | `ledger.service.ts` | `post` catches P2002 and reads the winner back. Postgres aborts the transaction on a constraint violation, so that read fails with 25P02 and the caller gets a `PrismaClientUnknownRequestError` — a 500, which is exactly what the recovery exists to prevent. Eleven of fourteen call sites pass a transaction, so it had never worked for them. |

Inside a transaction there is nothing to recover; rolling back is correct. The
fix is the shape of the failure, which is now a `ConflictException`.

### Cluster D — input that is not validated because the pipe cannot see it

| ID | Severity | Where | What |
|---|---|---|---|
| D-1 | **P2** | `chat.gateway.ts` | `@MessageBody()` with an inline type compiles to a `design:paramtype` of `Object`, which `ValidationPipe.toValidate` refuses to validate. The socket bypassed every rule the HTTP route enforces: length, URL shape, and whitelisting. One megabyte per message against the route's four thousand characters. |

Twenty-two `@Body()` parameters across the API have no class behind them. D-1 and
B-6 are the two whose payloads reach something that matters; the rest were traced
and are inert.

### Cluster E — one-off

| ID | Severity | Where | What |
|---|---|---|---|
| E-1 | **P2** | all 15 cursor-paginated queries | A cursor positions itself by the `orderBy` keys; every one of them ordered by a non-unique column. Measured: twenty tied rows walked four at a time returned twenty-three, three of them twice, on every run. Includes a brand's escrows and a person's own audit log. |
| E-2 | P2 | `tracking.service.ts` | `timingSafeEqual` of two empty buffers is `true`, and `conversionApiKey` is nullable — a link with no key would have accepted a conversion from anyone able to read the short code. Not currently reachable; the guard failed open, which is the wrong shape for a guard on money. |
| E-3 | P3 | `automations.service.ts`, `system-config.service.ts` | `String()` accepts everything, so an object became the literal "[object Object]" — a valid message, a valid tag, a valid CRM stage, and a valid announcement banner. |
| E-4 | P3 | `tracking.service.ts` | Two `audit.record` calls un-awaited where the other 66 await. |
| E-5 | P3 | `chat.gateway.ts` | Presence was announced with `server.emit`, which reaches every socket in the namespace. Any account learned when any other account came and went. |

## Reported and deliberately not fixed

- **The measured party holds the credential that writes the measurement.** A
  creator accepted on a campaign can create their own tracking link and is handed
  the `conversionApiKey`. The endpoint documents its caller as "the brand's
  backend server", and that key writes the conversion and revenue figures the
  brand later reads to judge that creator. It is the shape `ranking-trust`
  exists to prevent, in a different module. Fixing it means deciding who holds
  the key and how a brand retrieves one for a link a creator made; there is no
  endpoint for that today, so it is a product decision.
- **`createLink` accepts any `creatorId` from a brand** with no check that the
  creator is on the campaign, where `requestAddress` in the seeding module
  checks exactly that.
- **`cashfree.provider.ts` builds its webhook idempotency key with
  `String(objectId)`**, so an object-valued id would key as "[object Object]" and
  two unrelated events could collide. Only a validly-signed body reaches it, and
  the standing instruction is not to touch webhook code without being asked.

## What was attacked and came back clean

These are results, not omissions.

- **Transaction escapes.** 25 `$transaction` callbacks, 70 `tx` calls, zero uses
  of the outer client inside one.
- **BigInt and number never meet across `+`.** `restrict-plus-operands` is clean
  across the tree, which in a codebase built on paise would otherwise be a live
  `TypeError` in the money path.
- **Type-aware lint.** `no-misused-promises`, `no-unsafe-enum-comparison`,
  `only-throw-error`, `no-for-in-array`, `no-implied-eval` and `no-array-delete`:
  all clean.
- **Mass assignment.** No Prisma `data` anywhere spreads a caller-supplied
  object.
- **Route guards.** 348 handlers; 23 carry none, and each is deliberately public
  with its own check — a verified webhook signature, a pre-auth login step, a
  signed URL, a per-link key, or a health probe.
- **Organisation and agency scoping.** Every `orgId` comparison is fail-closed;
  no query is scoped by `orgId` alone where a null would widen it.
- **Object-level authorization in CRM.** Every write is preceded by an
  owner-scoped read that throws.
- **Schedulers.** Task handlers are idempotent under retry: the maturity job is a
  single conditional `updateMany`, and the only two other writes claim by status
  and return `'skipped'` on a zero count.
- **Signed URLs.** Expiry enforced, non-finite expiry refused, path resolved
  through the base directory and required to stay under it, constant-time
  signature comparison, served as an attachment with `nosniff`.
- **Secret comparisons.** Ten `timingSafeEqual` sites; nine compare against a
  freshly computed HMAC, which cannot be empty. The tenth was E-2.
- **Environment.** `JWT_SECRET` is required, must be at least 32 characters, and
  a development-looking placeholder is refused in production; Cashfree
  credentials and a metrics token are required there too.
- **Money field validation.** Contract totals, dispute awards, cancellation
  splits, invoice line items and content metrics are all `@IsInt()` with bounds.
- **Wallet mutations.** Five sites; release and the settled-payout reversal
  already claimed conditionally before writing. The other two were A-1 and A-2.
- **Content licences.** Every numeric term is `@IsInt() @Min(1) @Max(3650)`, and
  a renewal creates a new row rather than mutating the agreed one.

## Test quality

Two weaknesses were found in the tests themselves and fixed:

- The dispute service double answered `{ count: 1 }` to any `updateMany`, which
  would have let the new conditional claim pass whatever the guard said. It
  honours `where.status` now.
- The e2e database is separate and nothing applies migrations to it on a local
  run. A full 605-test run reported green against a schema missing two partial
  unique indexes added the same day — every test that passed did pass, but
  neither constraint was exercised. The run now refuses to start against a
  schema behind the code, naming the missing migrations and the command.

Every regression test added here was checked by breaking the fix and watching it
fail. The cursor guard names the file and line; the gateway metadata test fails
if a payload is typed inline again; the e2e drift guard was proved by marking a
migration unapplied.

## Process findings

- CI ran **no lint at all**. `lint:ci` existed for exactly that and nothing
  called it. Both it and the new `lint:promises` now run between the type-check
  and the unit tests.
- `npm run lint:promises` is new: one type-aware rule, about nine seconds, kept
  apart from the fast lint. It is the rule that would have caught the discarded
  rejected promise that once killed the API process.

## Remaining verified risks

- The three items under "reported and deliberately not fixed" above.
- Concurrency coverage is better than this audit first assumed, and the first
  draft of this document said otherwise. Simultaneous-request tests exist for
  release, withdrawal, dispute resolution, offers, seats, affiliate accrual,
  promo redemption, **cancellation acceptance** (two accepts, one wins, the
  ledger reconciles) and **refund settlement** (three deliveries with distinct
  event ids, one posting of two legs, nothing driven negative). The claim that
  refunds and cancellations were untested was wrong and is withdrawn.
- What is genuinely unproven is the *provider* side of every one of those: each
  test drives a mock.
- Everything that crosses the Cashfree boundary remains unexecuted. No code
  change in this audit alters that.

## Verification matrix

"Attacked" means a scan or a test was actually run against it in this pass, not
that the code was read past.

| Area | Attacked | Confirmed | Fixed | Regression test | Remaining risk |
|---|---|---|---|---|---|
| Auth | yes | 0 | — | — | none found; env validation and 2FA paths fail closed |
| Authorization (routes) | yes | 0 | — | — | 23 public routes, each verified |
| Authorization (object level) | yes | 0 | — | — | CRM, campaigns, partnerships all owner-scoped |
| Org / agency scoping | yes | 0 | — | — | every `orgId` comparison fail-closed |
| IDOR | yes | 0 | — | — | — |
| Mass assignment | yes | 0 | — | — | no Prisma `data` spreads a caller object |
| Payments (internal) | yes | 0 | — | — | — |
| Cashfree (boundary) | read only | 1 reported | no | — | never executed; `String(objectId)` key noted |
| Webhooks | yes | 1 (A-2) | yes | yes | provider signature never seen |
| Escrow | yes | 0 | — | — | — |
| Ledger | yes | 1 (C-1) | yes | yes | — |
| Wallet | yes | 2 (A-1, A-2) | yes | yes | — |
| Withdrawal | yes | 0 | — | — | already claimed conditionally |
| Payout | yes | 0 | — | — | provider side unexecuted |
| Refund | yes | 0 | — | — | concurrency already covered |
| Cancellation | yes | 0 | — | — | concurrency already covered |
| Disputes | yes | 1 (A-1) | yes | yes | — |
| Campaigns | yes | 3 (B-3, B-4, B-5) | yes | yes | — |
| Contracts | yes | 0 | — | — | money fields all `@IsInt` |
| Messaging | yes | 2 (A-6, D-1) | yes | yes | — |
| Socket gateway | yes | 2 (D-1, E-5) | yes | yes | — |
| Teams / seats | yes | 0 | — | — | fixed earlier; seat claim locks |
| Files / signed URLs | yes | 0 | — | — | expiry, traversal, constant time all correct |
| Serialization | partly | 0 | — | — | guard reads HTTP only; socket emissions read by hand |
| Schedulers | yes | 0 | — | — | handlers idempotent under retry |
| Rate limits | yes | 2 (A-4, A-5) | yes | yes | 120/min is the ceiling everything else assumes |
| Error paths | yes | 0 | — | — | 20 swallow sites, all deliberate |
| Database integrity | yes | 2 (A-3, A-5) | yes | yes | two partial unique indexes added |
| Concurrency | yes | 5 (cluster A) | yes | yes | provider side unproven everywhere |
| Input validation | yes | 10 (cluster B) | yes | yes | 20 inline-typed bodies remain, all traced and inert |
| Pagination | yes | 1 (E-1) | yes | yes | — |
| CI / process | yes | 2 | yes | yes (drift guard) | — |

## Production blockers

Unchanged, and none of them is code:

1. Cashfree sandbox credentials — `CASHFREE_CLIENT_ID` is empty and no provider
   call has ever run.
2. A public HTTPS origin, so a webhook can be delivered at all.
3. An EAS `projectId`; no store build is possible without one.
4. `SENTRY_DSN` unset.
5. A named grievance officer, as the IT Rules require.
6. The s.194-O threshold question, which needs a chartered accountant.
7. **A GitHub personal access token found in shell history is still live and
   must be revoked.** This cannot be done from here.
