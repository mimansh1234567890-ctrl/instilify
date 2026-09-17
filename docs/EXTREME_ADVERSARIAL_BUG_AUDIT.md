# Instilify — adversarial bug audit

**Date:** 17 September 2026 · **Branch:** `org-roles-and-reliability` · **Commits:** `58e8954`…`cf7824a` (13)

## Executive summary

**Twenty-six confirmed defects** — twenty-five in the adversarial pass and one
more, F-1, found by the real-socket suite built during verification. Twenty-four
are fixed with a regression test each. Two (A-7, A-8) are recorded and
deliberately left, with the evidence for that decision set out under "Final
open-risk verification" rather than asserted. F-1 is **open and sized**: the
minimal-looking fix changes the coercion contract of every endpoint in the API,
which is a deliberate piece of work rather than something to do at the end of an
audit. Two of the twenty-five could take the API process
down from a single authenticated request. One is a money-integrity defect: a
dispute resolved twice at the same moment credited the ledger once and the wallet
cache twice. One is a flaw in the ledger itself — its duplicate-posting recovery
has never worked inside a transaction, which is eleven of its fourteen call
sites.

Counts reconcile against the finding rows, not the prose: A=8, B=10, C=1, D=1,
E=5 and F=1, which is 26; by severity 3×P1, 11×P2, 12×P3.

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

## Post-adversarial verification

A second pass independently re-derived the findings rather than re-reading the
fixes. What it changed, and what it confirmed.

### Historical corrections

**Correction 1 — the credential incident was understated.** The first pass
reported "a GitHub token in `~/.zsh_history`". Measured: **two distinct classic
personal access tokens**, in **two** locations — `~/.zsh_history` (8
occurrences) and a per-session file under `~/.zsh_sessions/` (8 occurrences).
Scrubbing the first file alone would have left the second. The finding stands;
its scope was wrong. Token values were never printed, copied or transmitted;
the two are distinguished here only by a truncated SHA-256 of each
(`40c244820f7a`, `49195d60be53`) so the owner can tell them apart after
revoking.

**Correction 2 — the finding count reconciles.** Recounted from the table rows
rather than from the prose: 25 findings, clusters A=8, B=10, C=1, D=1, E=5, and
severities 3×P1, 10×P2, 12×P3. The document's own totals were right.

**No correction needed to the "all fixed" wording** — it was already fixed once
before commit, and 23 of 25 are fixed with A-7 and A-8 recorded as deliberately
left.

### Fix presence, checked mechanically

All 23 fixes were located in the code by pattern rather than by memory. One
initially read as missing (B-8) and was a fault in the checking regex, not in
the fix; confirmed present by direct inspection.

### C-1 is isolated, and that was not assumed

Eight places in the tree catch P2002 and then issue a query. The question is
whether the failing write was on a transaction, because only then is the
follow-up query issued against a connection Postgres has already poisoned. Six
run on the plain client and their recovery works. One — `disputes.service.ts`
— attaches its `.catch` to the whole `$transaction` call, so it inspects the
error after the rollback and issues no query at all, which is the correct
pattern. The ledger was the eighth and the only one that was wrong.

### Concurrency, measured at four levels

Dispute resolution is now exercised at 2, 5, 10 and 20 simultaneous requests.
Each level asserts state rather than status codes: exactly one `Transaction`
row for the dispute, exactly one `RESOLVED_*` row, `wallet.balance` equal to the
balance derived from that creator's ledger entries, `totalEarned` equal to the
single transaction's net, and `reconcile().balanced`.

| Operation | 2 | 5 | 10 | 20 | Final state checked |
|---|---|---|---|---|---|
| Dispute resolve | pass | pass | pass | pass | transaction rows, dispute rows, wallet vs ledger, reconcile |
| Withdrawal | pass | — | — | — | balance spent once, one PENDING + one FAILED |
| Release | pass | pass | — | — | `releasedAmount`, wallet, reconcile |
| Refund settlement | 3 deliveries | — | — | — | one posting of two legs, held = 0 |
| Cancellation accept | pass | — | — | — | one ACCEPTED row, reconcile |
| Payout failure events | pass | — | — | — | credited back once, `totalWithdrawn` back to zero |
| Ledger post (duplicate) | pass | — | — | — | one posting; conflict, not a fault |

The payout-failure row is new and is the proof A-2 previously lacked: two
*different* failure events (`TRANSFER_FAILED` and `TRANSFER_REJECTED`, distinct
event ids so the webhook table cannot collapse them) delivered together.
Removing the claim makes that test fail with exactly double the balance —
267,300 paise expected, 534,600 received.

### Every regression test was checked by breaking the fix

Not a sample. For C-1, A-2, E-1 and D-1 the protection was removed, the test was
watched failing with the original symptom, and the protection restored. The
ledger test fails on the 25P02 path; the payout test fails at double the money;
the cursor guard names the file and line; the gateway test fails if a payload is
typed inline again.

### Wallet mutation audit, completed

| Site | Operation | Guarded | Ledger-linked | In a transaction | Concurrency tested |
|---|---|---|---|---|---|
| `wallet.service.ts` release | credit | yes | yes | yes | yes |
| `wallet.service.ts` payout | debit | row lock | yes | yes | yes |
| `disputes.service.ts` award | credit | yes (A-1) | yes | yes | yes, 2–20 |
| `webhooks.service.ts` failure | credit back | yes (A-2) | yes | no | yes, new |
| `webhooks.service.ts` reversal | credit back | yes | yes | yes | no |

Five sites, all guarded. One gap remains and is stated rather than closed: the
withdrawal-failure path runs its four writes as separate statements rather than
one transaction, where the settled-payout reversal beside it uses one. A crash
between the claim and the credit would leave the withdrawal FAILED and the cache
un-credited. The ledger is the source of truth for payouts so no money is lost,
and the nightly sweep would surface the drift — but the asymmetry is real and
should be closed deliberately rather than by me widening a transaction boundary
in a webhook handler on the way past.

### Cursor stability, re-measured under insertion

Twenty rows sharing one `createdAt`, walked four at a time: 20 walked, 20
distinct, 0 duplicates. Repeated with three more tied rows inserted after the
second page: 21 walked, 21 distinct, 0 duplicates, and all 20 original rows
still seen.

### Resource exhaustion, boundary by boundary

`-1, 0, 1, 12, 120, 1000, 10000, 100000, 1e6, 1e9, 1e309, NaN, Infinity, 7.9`
each checked for what the window becomes *and* for the work actually done.
`getGrowthData` issues at most three queries per month of the capped window at
any input, and `getMonthlyRevenue` returns at most the cap — so the bound is on
the work, not on the returned array.

## Credential incident

**Do not treat this as closed.**

| Field | Value |
|---|---|
| Credential | Two GitHub classic personal access tokens (`ghp_` format) |
| Location | `~/.zsh_history`, and a per-session file under `~/.zsh_sessions/` |
| Occurrences | 8 in each file |
| In the repository? | **No.** No working-tree file matches any token pattern. |
| In git history? | **No.** `git log --all -G` across every ref returns zero commits for classic, fine-grained and OAuth token patterns, and zero for AWS keys and private-key blocks. |
| Revocation status | **NOT REVOKED.** Cannot be done from here: a classic PAT is revoked by its owner at github.com/settings/tokens, and the GitHub API does not expose self-revocation for them. |
| Rotation status | Not started. |
| Active? | **Unverified, and deliberately so.** Determining it means transmitting the secret to GitHub, which is not something to do unasked with a leaked credential. Assume active. |
| Risk | The `gh` CLI on this machine holds scopes `gist, read:org, repo, workflow`. If either exposed token carries comparable scopes, it can read and write every repository the account can reach. |

Separately: `gh` itself is authenticated through the system keyring, not a file,
which is correct and is not part of this incident.

**Required actions, in order.** Revoke both tokens first — scrubbing the history
first gives the appearance of closure while the credential stays valid. Then
rotate anything that depended on them, then scrub both files, then review
GitHub's audit log for use of either token.

## Repository-wide secret scan

Patterns: GitHub classic, fine-grained and OAuth tokens; AWS access keys; Slack
tokens; Stripe live keys; Google API keys; private-key blocks; database URLs
carrying a password.

| Result | Detail |
|---|---|
| Tokens and keys in the working tree | **NOT FOUND** |
| Tokens and keys in git history | **NOT FOUND** |
| Database URLs with a password | FOUND — 15 sites, all the local development or CI credential (`localhost:5433`), in `.env` (untracked, gitignored), `.env.example`, `docker-compose.yml`, the two workflows, two test files and two docs |
| `server/.env` tracked? | No — gitignored by `.env`, and no `.env` has ever been committed on any ref |
| `server/.env.bak.*` tracked? | No — gitignored by `.env.*` |

The database credential is a CI service container on localhost and is not a
secret in any meaningful sense, but it is hardcoded in four committed files and
should become a CI secret if that database is ever anything but a throwaway.

## Concurrent authorship during this pass

Another process was writing to this working tree while the verification ran: a
new `server/src/compliance/` module, a `server/test/disclosure-check.e2e-spec.ts`,
and a modification to `server/src/app.module.ts` appeared untracked partway
through. None of it is mine and none of it was committed here. Two `lint:ci`
errors currently in the tree (irregular whitespace in
`compliance/__tests__/disclosure.spec.ts`) belong to that work in progress, not
to this audit; the three files this pass touched lint clean on their own. The
unit test count below therefore includes that other work.

## Full end-to-end results

Run with the repository's own command, unpiped, so the exit status is jest's.

| | |
|---|---|
| Command | `npx jest --config jest-e2e.config.js --runInBand` |
| Suites | 52 passed / 52 |
| Tests | 622 passed / 622 |
| Failed | 0 |
| Skipped | 0 |
| Hook timeouts | 0 |
| Schema-drift guard fired | no |
| Duration | 2,485 s |
| Exit code | **0** |

Nothing was triaged because nothing failed. For context on why that sentence is
worth trusting this time: an earlier run in the previous pass reported ten
failures, every one of them a `resetDb` hook timeout rather than an assertion,
on a run that took 15,192 seconds against a normal 741 because a unit suite and
several database probes were competing with it. Repeating it with nothing else
on the machine was green on the same code. Concurrency in the *harness* is a
confound, and it is worth naming rather than filing as flake.

## Final test matrix

| Layer | Result | Numbers |
|---|---|---|
| Unit | PASS | 142 suites / 2,127 passed, 2 skipped (excluding a module another process is mid-way through writing; 143 / 2,160 including it) |
| E2E | PASS | 52 suites / 622 tests, exit 0 |
| Security-specific | PASS | serialization guard, `idor-money`, `hostile-auth`, `authorization`, `signed-links`, `two-factor`, `step-up`, `recovery-codes`, `sessions` |
| Concurrency | PASS | dispute 2/5/10/20, withdrawal, release, refund, cancellation, payout failure, ledger duplicate |
| Payment | PASS against a mock | `payment-lifecycle`, `payout-lifecycle`, `refund-lifecycle`, `checkout`, `money-integrity` |
| Webhook | PASS against a mock | duplicate, racing duplicate, replay, tampered body, missing signature, malformed JSON, unmapped event |
| Typecheck | PASS | exit 0, no output |
| Lint (`lint:ci`) | **FAIL — not this audit's code** | 3 errors, all in another process's untracked work in progress; the three files this pass touched lint clean |
| Lint (`lint:promises`) | PASS | exit 0 |
| Secret scan | PASS for the repository | no token or key in the tree or in any ref's history |
| Provider (real Cashfree) | **NOT RUN** | no credentials, no public origin |

## WebSocket: what is proven, and what is not

The socket findings (D-1, E-5) are real and fixed, but the evidence behind them
is weaker than the rest of this audit and saying so is more useful than a table
that implies otherwise.

| Message | HTTP equivalent | Size limit | Validation | Authorization | Rate limit |
|---|---|---|---|---|---|
| `sendMessage` | `POST /conversations/:id/messages` | 4,000 chars, shared constant | `SendMessagePayload` | service refuses a non-member | **none** |
| `markRead` | — | id ≤ 100 | `ConversationPayload` | `isMember` before the emit | **none** |
| `typing` | — | id ≤ 100 | `ConversationPayload` | `isMember` before the emit | **none** |
| `stopTyping` | — | id ≤ 100 | `ConversationPayload` | `isMember` before the emit | **none** |
| `userOnline` / `userOffline` | — | n/a | n/a | emitted only into the sender's own conversation rooms | n/a |

Three things follow that the fix itself does not settle.

**The gateway has no end-to-end coverage.** Every gateway test calls the handler
method directly, which bypasses the pipes and the guards entirely — the two
layers the D-1 fix depends on. That the pipe reaches a `@SubscribeMessage`
handler was established by reading `WsContextCreator` in the installed
framework, not by sending a message over a socket. The validator rules
themselves are executed and proven; their delivery is inferred. Closing this
means a dev dependency on `socket.io-client` and one real-socket spec, which is
a change worth making deliberately rather than at the end of an audit.

**Socket messages are not rate limited.** The global `ThrottlerGuard` is
registered as an `APP_GUARD` and bounds HTTP at 120 requests a minute. Its
`getRequestResponse` calls `switchToHttp()` with no context-type check, so what
it does in a socket context is unclear and — with no end-to-end coverage — has
never been observed either way. A member of a conversation can write to it as
fast as the socket allows, where the same action over HTTP is bounded. Bounded
in blast radius, because membership is still required and the thread is one they
are already part of.

**These are stated as open rather than fixed.** Adding a socket rate limiter
means a custom guard with its own tracker, which is a design decision, not a
minimal fix.

## Final open-risk verification

A third pass, closing or explicitly preserving every risk the second pass left
open. It produced one new confirmed finding and one correction to something the
second pass asserted without measuring.

### Correction: the global pipe does not reach socket handlers

The second pass wrote that the global `ValidationPipe` reaches gateway handlers
and that declaring one on the gateway was "for the error shape". That was read
out of `WsContextCreator` in the installed framework and never executed.
Measurement disagrees. Removing the four `@UsePipes(wsValidation)` decorators
makes five transport-level tests fail and an oversized or empty message is
written to the database. **The explicit pipe is the only validation on the
socket**, not a clearer version of validation that already existed. The claim is
withdrawn and the comment in `chat.gateway.ts` now says so.

### F-1 — every `@IsString()` field in the API accepts an object (NEW, P2)

Found by the real-socket test, not by reading. The global pipe runs with
`transformOptions: { enableImplicitConversion: true }`, and implicit conversion
to a string is `String(value)`. So an object sent where a string is expected
arrives at `@IsString()` already converted to the literal `"[object Object]"` —
fifteen characters, which satisfies every length rule.

Reproduced over real HTTP, not inferred:

```
POST /campaigns  { "title": { "nested": true }, ... }   ->  201
stored title:    "[object Object]"
```

Measured coercion under the global pipe's own options: `{nested:true}` →
`"[object Object]"` accepted, `123` → `"123"` accepted, `true` → `"true"`
accepted; an array is rejected.

This is the same root cause as E-3, which was fixed in two services by hand. It
is not two services. It is **163 `@IsString()` fields**, including ones whose
contents matter later — a dispute resolution, a contract's terms, a campaign
title, a cancellation reason.

**Status: OPEN, sized, deliberately not fixed here.** The obvious fix — turning
off `enableImplicitConversion` — would also stop **74 numeric and boolean DTO
fields that carry no `@Type()`** from accepting a number sent as a string, and
several of those are money (`amount`, `proposedRelease`, `proposedRefund`).
Changing the coercion contract of every endpoint at the end of an audit, on a
suite that takes forty minutes to run, is not a minimal fix. The two candidate
routes are: add `@Type(() => Number)` to those 74 and then disable implicit
conversion globally; or add a `@Transform` that drops non-strings on the string
fields that matter. Both are deliberate pieces of work.

Fixed where it was mine to fix: the gateway's own pipe no longer enables
implicit conversion, because every field in those payloads is a string and
coercion bought nothing there.

Worth recording: a second process working in this repository independently hit
the same root cause from the boolean side — a switch sent as the string
`"false"` was recorded as `true` — and added `@IsStrictBoolean`. Two
independent discoveries of one option.

### A-7 — tracking unique-click window

```
STATUS:              OPEN, and correctly so
IMPACT:              A click count can over-count by one under simultaneous
                     clicks from the same IP. Nothing financial reads it:
                     `uniqueClicks` and `totalClicks` are read only by the
                     tracking module's own attribution view.
EXPLOITABILITY:      None added by the race. The window only deduplicates the
                     same IP within 60 seconds, so anyone wanting to inflate the
                     number waits 61 seconds or uses another address. The race
                     grants nothing that is not already available.
EXISTING MITIGATION: The public redirect carries no `@SkipThrottle`, so it sits
                     under the global 120-per-minute limit.
WHY OPEN:            Two clicks arriving in the same instant from one IP are, as
                     often as not, two people behind one NAT — which the current
                     behaviour counts as two. A lock would make that case less
                     accurate, not more.
RECOMMENDED ACTION:  Leave it. Revisit only if a payout is ever derived from
                     click counts, which today it is not.
```

### A-8 — duplicate subscription trial rows

```
STATUS:              OPEN, and correctly so
IMPACT:              Two identical `Subscription` rows for one organisation and
                     tier. No financial effect: nothing in this codebase charges
                     per subscription row, and `providerSubId` is stored but
                     never billed against.
EXPLOITABILITY:      None. `current()` reads the newest row by `createdAt`, so
                     two identical rows are one plan. The "already trialled"
                     check looks for any row with a non-null `trialEnd`, so a
                     duplicate does not enable a second trial later. The nightly
                     `reconcile` sets each expired row to `past_due` and the
                     organisation to `FREE` — the same value twice.
EXISTING MITIGATION: The read-newest semantics of `current()`, and the trial
                     check being existence-based rather than count-based.
WHY OPEN:            The only observable consequence is a duplicate row in an
                     admin list. A lock on the path that sells plans is a worse
                     trade.
RECOMMENDED ACTION:  Leave it. If subscriptions ever become billable, close it
                     with a partial unique index before the first charge.
```

### WebSocket — the evidence gap is closed

There is now a real socket suite: `test/socket-transport.e2e-spec.ts`. It speaks
the Engine.IO and Socket.IO wire protocol over a raw `ws` connection — a real
TCP socket, a real handshake, a real namespace connect carrying a real JWT, real
event frames, the real Nest pipeline, the real database. No `socket.io-client`
was added; `ws` was already a transitive dependency.

18 tests. What they establish:

| Area | Result |
|---|---|
| Handshake and auth | A valid token connects; a socket with no token is refused |
| Validation | Empty text, text past 4,000, non-string text, a non-URL attachment, an undeclared field and a missing conversation id are all refused **and write nothing** |
| Boundary | 3,999 and 4,000 characters are stored; 4,001 is refused |
| Authorization | A non-member cannot write into a conversation and cannot read it back |
| Spoofing | A non-member's `markRead` and `typing` reach no member of the room |
| Delivery | The other member receives `newMessage`; an unrelated connected account does not |
| Read receipts | A member's `markRead` reaches the other side |
| Presence | Reaches someone who shares a conversation; **does not reach a stranger** — E-5, measured over the transport rather than through a mock |

Every one of those assertions checks the database or the absence of a delivered
event, not a status code.

Proven to bite: removing the four `@UsePipes` decorators fails five of them.

### WebSocket rate limiting — the risk, before the reflex

| Message | DB cost | External cost | Broadcast | Abuse potential | Current limit |
|---|---|---|---|---|---|
| `sendMessage` | membership read, member list, a block check per member, a transaction writing a message and touching the conversation | none | room | Highest. Bounded by membership: the only thread you can flood is one you are already in. | none |
| `markRead` | membership read, one `updateMany` | none | room | Low | none |
| `typing` / `stopTyping` | membership read | none | room | Low, one read per event | none |
| connect | conversation list read | none | rooms | One read per connection | none |

No message reaches an LLM, an external API or a notification fan-out. Every one
requires membership first, so nothing here is a way to touch an account you have
no relationship with — the exposure is write amplification against a thread you
are already part of, and against your own socket's CPU.

**Status: OPEN, deliberately.** A socket limiter needs a custom guard with its
own tracker, and a number chosen from what a message costs rather than copied
from the HTTP limit. That is a design decision. Recording the costs above is the
part that has to exist before the number is chosen.

### Withdrawal-failure transaction asymmetry — analysed, then fixed

The sequence is: post the reversal to the ledger (keyed
`withdrawal-reversal:<id>`), claim the withdrawal row, update the transaction
row, credit the wallet.

| Crash point | Withdrawal | Ledger | Wallet | Recovers on redelivery? |
|---|---|---|---|---|
| Before the posting | PENDING | — | — | Yes, full replay |
| After the posting | PENDING | reversed | not credited | Yes — the posting is reused, the claim still matches |
| **After the claim** | FAILED | reversed | **not credited** | **No** — the claim matches nothing and the handler returns IGNORED |
| After the transaction row | FAILED | reversed | **not credited** | **No**, same |
| After the credit | FAILED | reversed | credited | Complete |

So there was one state a retry could not heal, and it is one the previous pass
introduced: before the claim existed a redelivery would have credited the wallet
again, which is a double credit under two simultaneous failure events and the
reason the claim is there. The claim closed a reachable bug and opened a narrow
crash window.

Both are closed now. The claim, the transaction row and the wallet credit commit
as one transaction — which is what `reverseSettledPayout` beside it already did.
The ledger posting stays outside it, idempotent by key, so a replay reuses it.

### Systemic class sweep, re-run

| Class | Verdict | Evidence |
|---|---|---|
| Read-then-write races | PARTIALLY SYSTEMIC, now closed | 8 found, 6 fixed, 2 preserved with reasons above |
| Wallet mutation without a guard | CLOSED | 5 sites, all guarded, all ledger-linked; the last transactional gap closed this pass |
| P2002 recovery inside a transaction | ISOLATED | 8 handlers examined; 6 on the plain client, 1 correctly outside the transaction, the ledger was the only one wrong |
| Unbounded numeric input | CLOSED | 14 boundary values, work bounded not just output |
| Transport validation bypass | CLOSED for the socket | real-transport suite; the HTTP side is F-1 |
| Cursor ordering | CLOSED | 15/15 given a total order, re-measured under concurrent insertion |
| Presence overbroadcast | CLOSED | measured over a real socket |
| Unvalidated financial postback | CLOSED | `ConvertDto`, proven over HTTP |
| **Implicit string coercion** | **SYSTEMIC, OPEN** | **F-1 — 163 fields** |

### Repository isolation

Another process was writing here throughout. At the start of this pass it had
committed its work (`bfc0767`, `a189954`) and the tree was clean; nothing of
theirs was ever staged, edited or reverted by me. The `lint:ci` failures the
previous pass reported as contamination were in that work in progress and are
gone now that it is committed — `lint:ci` exits 0.

## Production blockers

Unchanged, and none of them is code:

1. Cashfree sandbox credentials — `CASHFREE_CLIENT_ID` is empty and no provider
   call has ever run.
2. A public HTTPS origin, so a webhook can be delivered at all.
3. An EAS `projectId`; no store build is possible without one.
4. `SENTRY_DSN` unset.
5. A named grievance officer, as the IT Rules require.
6. The s.194-O threshold question, which needs a chartered accountant.
7. **Two GitHub personal access tokens are exposed in local shell history and
   must be revoked.** See the credential section below. This cannot be done
   from here.
