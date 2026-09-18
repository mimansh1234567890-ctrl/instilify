# Backend Production Gate

**Scope** — the NestJS server at `server/`. No UI, web or mobile file was opened or changed.
**Baseline** — branch `org-roles-and-reliability`, clean tree at `416b115`.
**Head at the time of writing** — `c7d62f7`.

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

### Payment Gateway API version is three releases behind

This sends `x-api-version: 2023-08-01`. The current version is `2026-01-01`.
`2023-08-01` is still listed by Cashfree as a supported previous version and no
sunset date is published, so this is not broken today. It is also not something
to change under a test suite that cannot reach a sandbox. Move it with the
sandbox verification above, not before.

### The nightly integrity sweep's memory grows with the ledger — **scale blocker**

`integrity.service.ts`, `escrowMovements()` loads **every** `ESCROW_HELD` ledger
entry into memory. The ledger is append-only, so this grows without bound. It is
fine now and it does not fail gradually: it works until the sweep OOMs, which on
a default heap is somewhere around a few million entries — order of 200k–500k
completed deals.

Not fixed here deliberately. The correct fix is per-escrow batching or SQL
aggregation inside the invariant engine, and rewriting the money-invariant
engine at the end of an adversarial pass is how a safe system becomes an unsafe
one. It is named here with its threshold so it is scheduled rather than
discovered.

### A refund delivered before its own order is never reconciled

If a `refunds/create` delivery is processed before the `orders/paid` that earns
the commission, the refund is answered terminally — there is nothing to reverse
yet — and nothing replays it when the order lands. The commission stands on a
refunded sale until a person settles it.

The window is narrow: it needs a refund to arrive while the order delivery is
still being retried. Pinned by
`leaves the commission standing when a refund is delivered before its order` so
it cannot change silently. Closing it needs the refund parked against the order
number and replayed when the conversion appears — a durable record this module
does not have.

### Cumulative partial refunds do not claw back

Five ₹1,000 refunds against a ₹5,000 order never become one full reversal; each
is weighed against the order on its own. Deliberate — a proportional reversal
changes a financial state machine and deserves its own design — and pinned by a
test.

### Content Security Policy is off

`helmet({ contentSecurityPolicy: false })`. Right for a JSON API, thinner than
it should be for the four routes that render HTML. Those four escape every
user-controlled value, verified above, so CSP would be a second line rather than
the only one. Worth adding; not a blocker.

---

## 5. Verification, with real exit codes

Captured by redirecting to a file and reading `$?` on the next statement — never
through a pipe, which reports the last command's status and has produced
meaningless readings in this repository before.

| Check | Exit | Result |
|---|---|---|
| `tsc --noEmit` | 0 | clean |
| `lint:ci` | 0 | 0 errors, 14 warnings (cap 20) |
| `lint:promises` | 0 | clean |
| `npm test` (unit) | 0 | 2185 passed, 3 skipped, 146 suites |
| `prisma validate` | 0 | clean |
| commerce e2e | 0 | 40 passed |
| tracking / sessions / creator-search / portfolio e2e | 0 | 45 passed |
| full e2e | 0 | 707 passed, 56 suites, 63 min |

The full e2e run takes an hour on this machine, almost all of it in password
hashing during the ~1,400 account registrations the suites create. That is the
hash cost doing its job rather than a fault, but it is worth knowing before
somebody puts this in a pipeline with a 30-minute timeout.

---

## 6. Verdict

**BACKEND NOT YET PRODUCTION READY.**

Not because of the code that is here. The five defects found this pass are
fixed, each with a test that fails without its fix, and the structural hole that
let an unguarded controller ship is now closed in a way that fails loudly.

It is not ready for one reason, and it is the same reason it was not ready
before this pass began:

> **No line of the money path has been exercised against a real provider.**

Everything about Cashfree and Shopify in this repository is verified against a
mock we wrote and documentation we read. That is genuinely worth something — it
caught a version mismatch, a fail-open freshness check and a signature taken
over the wrong bytes — and it is not the same as a payment that actually
settled.

The two other open items are scheduled, not blocking: the sweep's memory ceiling
has a known threshold and a known fix, and the out-of-order refund is pinned.

**To close the gate:**

1. Cashfree sandbox — create, pay and webhook one order end to end; run one
   payout to a test beneficiary. Record the real headers received.
2. One Shopify development store — connect it and take one real `orders/paid`
   delivery, signed by the store's own key.
3. Then, and only then, move `x-api-version` forward against the sandbox.

Items 1 and 2 are the gate. Nothing in this repository can close them.
