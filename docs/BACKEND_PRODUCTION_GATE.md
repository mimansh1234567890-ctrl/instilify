# Backend Production Gate

**Scope** — the NestJS server at `server/`. No UI, web or mobile file was opened or changed.
**Baseline** — branch `org-roles-and-reliability`, clean tree at `416b115`.
**Head at the time of writing** — see the log; this section is rewritten each pass.

A note on what this document is. It is not a certificate. It records what was
attacked, what broke, what was fixed with a test that fails without the fix, and
what is still open. The verdict at the bottom follows from that list rather than
from the test suite being green — a green suite means the things somebody
thought to check are still true.

---

## 1. Findings

Five defects were found, proven, fixed, and covered by a regression test that
was watched failing before the fix went in. Each fix was then removed again and
the test watched failing a second time, except where the test was written first
and its failure was the proof.

### P1 — a failed delivery was never retried, and the money was a creator's

`commerce-webhooks.service.ts`, `claim()`.

```ts
if (existing && existing.status !== 'RECEIVED') return false;
```

`FAILED` is not `RECEIVED`, so a delivery that lost a database connection for a
moment was terminal. Shopify's retry — the recovery mechanism — was answered
`duplicate` on every attempt, and the sale was never recorded. No error, no
alert, no row: a creator's commission simply did not exist.

The Cashfree handler beside it has always treated only `PROCESSED` and
`IGNORED` as finished, for exactly this reason.

**Fixed** — only `PROCESSED` and `IGNORED` are terminal; `settle()` widened to
`{ in: ['RECEIVED', 'FAILED'] }` because a row this run reclaimed may have
arrived as `FAILED`.
**Test** — `reprocesses a delivery recorded as failed, because that is what a retry is for`.
**Removal-proof** — removing the fix fails that test and only that test.

### P2 — a permanent refusal answered 4xx, so the provider retried for two days

`commerce-webhooks.service.ts`, `handle()`.

`redeem` raises `BadRequestException` for conditions that are permanent for an
order: a paused code, an expired code, a sale outside the attribution window, a
campaign with no terms. That reached the controller as a 4xx, and Shopify reads
any non-2xx as "not delivered" — 19 attempts over 48 hours against a sale that
can never be attributed.

**Fixed** — a refusal is recorded as its own outcome and answered normally.
Anything that is *not* a refusal still throws, because a real fault is what a
retry is for.
**Test** — `answers a refusal the provider should stop retrying, not an error`.
**Removal-proof** — confirmed.

### P2 — the Cashfree webhook freshness check failed open

`cashfree.provider.ts`, `verifyWebhook()`.

```ts
const age = Math.abs(Date.now() - Number(timestamp) * (timestamp.length <= 10 ? 1000 : 1));
if (Number.isFinite(age) && age > WEBHOOK_MAX_AGE_MS) throw new Error('Webhook timestamp is too old');
```

Anything `Number()` could not parse became `NaN`, so `Number.isFinite(age)` was
false and the check was skipped in silence. Not forgeable — the signature still
had to match, and the timestamp is inside the signed payload — but replay
protection is the only thing standing between a captured delivery and a second
application of it during a recovery window, and it would have switched itself
off the day the provider changed the format of a header this repository does not
control.

**Fixed** — `webhookTimestampMs` reads epoch seconds, epoch milliseconds and
ISO-8601, and returns `null` for anything else, which lands as a refusal naming
the value. The HMAC is now taken over the timestamp and then the raw bytes
rather than over `rawBody.toString('utf8')`, so a body that is not valid UTF-8
verifies as sent.
**Tests** — `refuses a timestamp it cannot read rather than skipping the age check`,
`reads an ISO-8601 timestamp`. Both written first and watched failing.

### P2 — open redirect on the one domain this product asks creators to publish

`tracking.service.ts`, `createLink()`.

```ts
try { new URL(params.destinationUrl); } catch { throw new BadRequestException('Invalid destination URL'); }
```

That answers "does this parse", which is a different question.
`javascript:alert(1)`, `data:text/html,…`, `file:///etc/passwd` and `vbscript:`
all parse, and were stored and then handed to whatever renders a link's
destination. Any `http(s)` host parsed too, which turned
`instilify.com/t/XXXXXXXX` into a redirect to it — a branded, shareable
phishing primitive mintable by any creator accepted on any campaign.

**Fixed** — `webAddress()` requires `http:`/`https:`, refuses embedded
credentials (`https://instilify.com@evil.example/` reads as our domain and
resolves to theirs), and bounds the length. Checked on the way out as well as
on the way in, because rows written before the rule existed are still in the
table and `resolveLink` is the line whose return value reaches `res.redirect`.
**Tests** — six hostile schemes, the credential form, an ordinary address that
must still pass, and a stored hostile row resolving to `null`.

### P2 — seven request bodies were not validated at all

`ValidationPipe` decides whether to validate from `design:paramtype`. An inline
type — `@Body() body: { topic: string }` — emits `Object`, which `toValidate`
refuses. The pipe silently does nothing: no `whitelist`, no
`forbidNonWhitelisted`, no decorators, no length.

The worst was `POST /ai/chat`, which spread the caller's `messages` straight
into a paid completion request. Any signed-in account could send
`{ role: 'system', … }` and replace the assistant's instructions, or a megabyte
of text and bill it to us. `POST /ai/captions` called `platforms.join()` without
checking it was an array, so a string was a 500. `PUT /profile/media-kit` wrote
an unbounded `any[]` into a JSON column on the caller's own row.

**Fixed** — classes with `class-validator` decorators on all seven. `system` is
deliberately not an allowed chat role. The three bodies that are genuinely
free-form are listed with reasons in a test rather than left to notice.

---

## 2. The structural gap, and what now closes it

Authentication in this application is **opt-in**. `app.module.ts` registers one
global guard — the throttler. A controller is unauthenticated until somebody
writes `@UseGuards(JwtAuthGuard)` on it, and nothing in the type system, the
linter or the test suite would have said a word about one that forgot.

Two guard tests now hold that shut.

**`every-route-is-guarded.spec.ts`** reads all 353 routes from source and holds
the 29 that carry no JWT guard to an explicit list, each with the reason it is
safe to call without an account — the credential-granting auth routes, five
signed links, two provider callbacks, four deliberately published pages, three
infrastructure probes, two tracking routes. It fails in both directions: an
unlisted open route, and a listed route that has since been guarded or removed.
It also asserts that the public routes carrying a non-JWT credential still check
it.

**`request-bodies-are-validated.spec.ts`** asserts every `@Body()` binds a class,
lists the three exceptions with reasons, and pins the pipe's own `whitelist` and
`forbidNonWhitelisted`.

**This is not theoretical.** While adding the DTO classes above, the insertion
placed them between `@UseGuards(JwtAuthGuard)` and the controller each belonged
to, so the guard decorated the DTO instead — silently removing authentication
from every route on four controllers. It compiled. `tsc` was clean. No existing
test noticed. `every-route-is-guarded.spec`, written an hour earlier, failed
with all seventeen routes named.

---

## 3. Attacked, and nothing found

Recorded as results, because a clean scan is only worth something if the scanner
was shown to work. Five of these are mechanical detectors, and each was run
against a deliberately planted instance of the bug it looks for and watched
catching it before its silence was trusted: ownership scoping, guard ordering,
unconditional status writes, unvalidatable request bodies, and the route guard
test. The remaining rows are readings of specific code rather than scans, and
are described as such.

| Area | Method | Result |
|---|---|---|
| Object-level ownership | every method taking an owner id, checked for whether it uses it | 0 that never use it; detector caught a planted one |
| Guard ordering | authz guards running before authentication | 0 of 353 routes |
| `@Roles` without `RolesGuard` | route inventory cross-check | 3, all on `StaffGuard`, which is strictly stronger and defaults to SUPER_ADMIN |
| Invalid state transitions | status writes not conditioned on the current status | 22 candidates, all protected by a prior conditional claim, a `FOR UPDATE`, or no money |
| Scheduler double-execution | claim mechanism | `FOR UPDATE SKIP LOCKED` inside a transaction — correct |
| Cancellation double-refund | concurrent accept | the escrow claim pins status *and* `releasedAmount`; the loser refuses |
| Server-rendered HTML | every interpolation in four public pages | all user-controlled values escaped |
| File serving | traversal, signature, type, disposition | resolve+prefix guard, HMAC with expiry, allowlisted type, `nosniff`, `attachment` |
| `@Query()` / `@Param()` whole-object bindings | same `design:paramtype` class | 0 |
| Committed secrets | tracked tree scan for token shapes | 0 |
| Cashfree contract | re-read against live docs | auth headers, signed string, algorithm, encoding and Payouts version all still match |

---

## 4. Open, and honest about it

### Provider verification is local only — **blocker for the money path**

Every Cashfree and Shopify assertion in this repository is verified against a
signing mock and against the published documentation. **No call has been made to
a Cashfree sandbox or a real Shopify store.** A local pass is not a provider
verification, and this gate does not claim one.

Closing it requires: a Cashfree sandbox order created, paid and webhooked
end-to-end; a payout to a test beneficiary; and one Shopify development store
connected with a real `orders/paid` delivery. Until then the money path is
proven correct *against our reading of the contract*, which is not the same as
proven correct.

**The tooling for all of it now exists and is tested**, so this is a step
somebody with credentials takes rather than a project.
`docs/PROVIDER_VERIFICATION.md` is the runbook. The cheapest step is also the
one that closes the most: `npm run verify:delivery <file>` takes a **single real
webhook delivery** copied out of either provider's dashboard and runs it through
the production verifier — no public URL, no API keys, five minutes — and that
alone settles whether each provider signs the way this code believes.
`npm run verify:cashfree` covers order creation, the API-version question and,
with `--payouts`, a ₹1 transfer to a test beneficiary.

Both refuse to run without credentials (exit 3) rather than passing vacuously,
and the sandbox script refuses outright when `CASHFREE_ENV` is production
(exit 4).

### Payment Gateway API version is three releases behind

This sends `x-api-version: 2023-08-01`. The current version is `2026-01-01`.
`2023-08-01` is still listed by Cashfree as a supported previous version and no
sunset date is published, so this is not broken today. It is also not something
to change under a test suite that cannot reach a sandbox.

`verify:cashfree` now **asks the account** which of `2023-08-01`, `2025-01-01`
and `2026-01-01` it is served, instead of leaving the question to the
documentation. Move `CASHFREE_API_VERSION` to a version that answered there, and
not before.

---

## 5. Closed on the second pass

Six things. Three were open when this document was first written, one was
written down as a limitation and should not have been, one had not been looked
at, and the last is the tooling that turns the remaining blocker into a command
somebody can run. They are recorded here rather than deleted, because how a thing was
closed is part of knowing whether it is.

### The nightly sweep no longer grows with the ledger

`escrowMovements` read every ESCROW_HELD entry in one query and kept an object
per row, which followed the number of times money had ever moved. It now reads
in pages of 5,000 and sums into one bucket per (escrow, kind, sign), so what
survives a scan is proportional to escrows rather than to postings.

Splitting on the **sign** as well as the kind is what makes the aggregation
exactly equivalent to the version that kept every row: `escrowHeldSound` counts
only funding movements whose delta is positive, and `classify` happens to
guarantee that today — so netting would give the right answer by luck rather
than by construction. Unclassified postings are still kept individually,
because each is a violation that must name its own posting, capped at a
thousand with a marker row stating how many were not listed.

The 47-test money-integrity e2e suite — positive and negative cases for every
invariant — is unchanged and green, which is the real proof that detection did
not change. Removal-proofs: dropping the cursor fails the two paging tests;
dropping the sign from the bucket key fails the one that pins it.

*A note on that last one.* The first version of the sign test used two
different **kinds**, so removing the sign from the key did not fail it — the
test asserted something it did not actually check. The removal-proof is what
showed that, which is the entire reason for doing it rather than trusting a
green test.

### A refund that overtakes its order is now applied when the order lands

`CommercePendingRefund` parks what `refund()` cannot attribute, and `order()`
reads it — on the duplicate path too, because a retry after a failed clawback
is precisely when it matters. The clawback runs *before* the row is removed, so
a transient error leaves something for the retry to find. The largest parked
refund wins, claimed conditionally so two deliveries landing together cannot
lose the larger. A nightly `commerce-refund-purge` forgets rows whose order was
never coming, so the table does not become the next unbounded thing.

Six e2e tests: the full reversal, the partial one left for a person, the larger
refund winning, one store's parked refund not touching another's order, the
purge removing an aged row, and the purge leaving a fresh one. Removal-proofs:
without the parking four fail, without the read-back three.

### Splitting a refund no longer dodges the clawback

Written down on the first pass as a deliberate design limitation: five ₹1,000
refunds against a ₹5,000 order never became one reversal, because each refund
was weighed against the order on its own.

Calling that a limitation was the mistake. It is a **loophole a brand can use on
purpose** — refund in chunks, keep the commission — and the reasoning that
excused it conflated two different things:

- a *proportional* reversal (refund 40% → claw back 40%) genuinely is a new
  financial state machine, and is still out of scope;
- a *cumulative threshold* (refunds reach 100% → the existing all-or-nothing
  clawback fires) is the same operation this code already performs, with a
  correct trigger instead of a wrong one.

Only the second was ever needed. `CommerceRefund` now holds one row per refund,
keyed on the provider's own refund id, and the comparison is against their sum.
Nothing about the reversal changed.

The identity is what makes it safe. Deliveries are not refunds: the same refund
arrives under several webhook ids, and counting deliveries would reverse a sale
nobody refunded. The unique index on `(shopId, externalId)` decides that, not a
read. Rows for a real sale are kept forever, because a refund a year later has
to count against the ones before it; only refunds whose order was never
attributed are purged, in bounded batches.

Removal-proofs: keeping only the largest refund instead of summing fails two
tests; dropping the per-refund identity fails the one that sends the same refund
five times.

### Fourteen known vulnerabilities in production dependencies, now none

Not on the first pass's list because it had not been looked at, which is its own
finding: `npm audit --omit=dev` reported **14 advisories, 11 of them high**, and
nothing in this repository was checking.

What was actually reachable mattered more than the count:

| Package | Reachable here? |
|---|---|
| `multer` 2.2.0 | **Yes.** It is the file-upload path. Denial of service via crafted multipart field names, from any authenticated account. The file-size-bypass advisory needs an async `fileFilter`, which this application does not set. |
| `nodemailer` 9.0.5 | Barely. Recipients are always the account's own registered address and no domain allow-list is configured, so the two bypass advisories have nothing to bypass; the quadratic address parser is a theoretical DoS behind `@IsEmail`. |
| `qs` 6.15.3 | Yes, as Express's query parser. |
| `js-yaml` 5.2.1 | Only through `@nestjs/swagger`, parsing a document this application generates. |
| `deepmerge-ts`, `uuid` | No. The first is the Prisma **CLI** config loader; the second's advisory is `v3/v5/v6` called with a `buf`, and the one use here is `v4`. |

Fixed by pinning the transitives with `overrides` — `multer ^2.4.0`, `qs
^6.16.0`, `js-yaml ^5.4.2`, `uuid ^11.1.1`, `deepmerge-ts ^8.0.0` — and moving
`nodemailer` to `^9.1.1`. Deliberately not by bumping `@nestjs/platform-express`
11 → 12, which is the other way to reach multer 2.4.0 and is a major framework
upgrade nobody asked for at the end of a security pass.

`npm audit --omit=dev` now exits **0** with **0 vulnerabilities**. The two
overrides that cross a major version were verified rather than assumed: `prisma
validate` and `prisma generate` both still exit 0 with `deepmerge-ts` 8, and the
`uuid` v4 import typechecks and passes its suites.

### The document pages carry a policy

`default-src 'none'`, no script source of any kind, `base-uri` and
`form-action` pinned, on all four server-rendered HTML routes. Escaping remains
the defence and is still tested where it lives; this is the second line for the
day somebody adds a field and forgets.

The checkout page is the exception, and it is now **watched rather than
enforced**. It loads Cashfree's SDK and runs an inline script against their
origins, and a policy written against a provider no test here can reach is a
policy that breaks payments the first time it is wrong — so it sends
`Content-Security-Policy-Report-Only`, which blocks nothing and reports what it
would have blocked. Take one sandbox payment with the console open, read the
violations, then change the header name to enforce it. A test asserts that the
report-only header is present and the enforcing one is not, so it cannot be
switched on blind.

---

## 6. Verification, with real exit codes

Captured by redirecting to a file and reading `$?` on the next statement — never
through a pipe, which reports the last command's status and has produced
meaningless readings in this repository before.

| Check | Exit | Result |
|---|---|---|
| `tsc --noEmit` | 0 | clean |
| `lint:ci` | 0 | 0 errors, 14 warnings (cap 20) |
| `lint:promises` | 0 | clean |
| `npm test` (unit) | 0 | 2192 passed, 3 skipped, 147 suites |
| `prisma validate` | 0 | clean |
| `npm audit --omit=dev` | 0 | 0 vulnerabilities (was 14, 11 high) |
| money-integrity + commerce + signed-links + scheduler + platform-revenue e2e | 0 | 115 passed |
| tracking / sessions / creator-search / portfolio e2e | 0 | 45 passed |
| full e2e, first pass | 0 | 707 passed, 56 suites, 63 min |
| full e2e, second pass | 0 | 713 passed, 56 suites, 25 min |

The full e2e run takes between 25 and 63 minutes on this machine depending on
what else is running, almost all of it in password hashing across the ~1,400
account registrations the suites create. That is the hash cost doing its job
rather than a fault, but it is worth knowing before somebody puts this behind a
30-minute CI timeout.

**One run in three failed, and it is worth saying exactly how.** Between the two
green runs above, a full pass exited 1 on `seeding.e2e-spec.ts` — not an
assertion, but `beforeEach(resetDb)` exceeding jest's 120-second hook budget.
That run took 3,345 seconds on a machine carrying other work; the run after it
took 1,495. The same suite passes alone in 99 seconds (24 of 24, exit 0) and
passed inside the green full run.

The evidence points at the hook running out of budget under load rather than at
anything in the product: `resetDb` sets `lock_timeout = '5s'` and names the
relation when something holds a lock, so a blocked TRUNCATE would have failed in
five seconds with an explanation instead of hanging for two minutes. **The
mechanism was not proved**, though, so it is recorded as an unexplained flake
rather than dismissed. It matters for CI: a suite that occasionally exceeds a
per-hook timeout under load will fail a pipeline, and the fix is to give the
hook a budget that matches the machine rather than to retry until it is
green.

---

## 7. Verdict

**BACKEND NOT YET PRODUCTION READY.**

Not because of the code that is here. The six defects found across this pass are
fixed, each with a test that fails without its fix; the structural hole that let
an unguarded controller ship is closed in a way that fails loudly; the sweep, the
out-of-order refund, the document policy and fourteen dependency advisories are
shut.

It is not ready for one reason, and it is the same reason it was not ready
before this pass began:

> **No line of the money path has been exercised against a real provider.**

Everything about Cashfree and Shopify in this repository is verified against a
mock we wrote and documentation we read. That is genuinely worth something — it
caught a version mismatch, a fail-open freshness check and a signature taken
over the wrong bytes — and it is not the same as a payment that actually
settled.

Everything else this repository could close is closed. The sweep's memory
ceiling, the refund that overtakes its order and the missing policy on the
document pages were the three open engineering items at the first writing, and
section 5 records how each was shut and how that was proved. What remains open is the
provider verification and the API version that should move with it. Nothing
else — and section 5 includes the limitation this document itself talked itself
into on the first pass, which was a loophole rather than a design.

**To close the gate:**

1. Cashfree sandbox — create, pay and webhook one order end to end; run one
   payout to a test beneficiary. Record the real headers received.
2. One Shopify development store — connect it and take one real `orders/paid`
   delivery, signed by the store's own key.
3. Then, and only then, move `x-api-version` forward against the sandbox, and
   write the checkout page's Content-Security-Policy against a payment you can
   watch succeed.

Items 1 and 2 are the gate. They need credentials, not code, and nothing in
this repository can close them.
