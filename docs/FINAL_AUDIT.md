# Instilify — Final Audit and Dependency Plan

**Date:** 15 August 2026 · **HEAD:** `4a272df`+
**Scope:** §0 (verify current state), §94 (dependency plan), §93 (go / no-go)

This is the first three steps of the master prompt, done honestly. It is not
the whole prompt, and the reason is in the plan below rather than buried at the
end.

---

## Verdict

# PRODUCTION NO-GO

Not because the code is weak — the transaction spine is genuinely good — but
because **no payment has ever been executed, nothing is hosted, and the repo
exists on one disk.** Those three are unconditional gates in §89, and none of
them is engineering work I can do: each needs an account or a credential that
only the owner can create.

Everything else in this document is subordinate to that.

---

## Measured, not estimated

| | Count |
|---|---:|
| Mobile screens | 104 |
| …behind an honest "not built" gate | 39 |
| …still containing a `notReady` control | 52 |
| …of those, reachable rather than gated | 13 |
| Web screens | 3 |
| Server modules | 28 |
| Schema models | 52 |
| Unit tests | 633 |
| e2e tests | 44 |
| Live verification assertions | 311 |

Live assertions: 106 UI contract · 61 journey · 32 product P0 · 26 creator
card · 25 invite · 20 receipt · 12 payment flow · 11 ready-to-fund · 9 email ·
9 infrastructure.

**Counted on the date above, not carried forward.** The previous revision of
this table said 572 unit tests, 13 e2e and 56 `notReady` screens, all of which
had stopped being true.

---

## §1 — Foundation: verified, preserved

Double-entry ledger in integer paise, idempotent postings, conditional-claim
concurrency, object-level authorization, escrow with fee withheld once,
disputes that freeze money, audit rows on every deal transition, backup and a
restore that was actually performed. None of it was rewritten. Every change
this session was a guard placed *in front of* it.

Debits equalled credits after every attack and every journey run.

---

## §4 — Business invariants: implemented and tested

| Invariant | Status |
|---|---|
| Accepted offer is the authoritative amount | ✅ |
| Contract amount = accepted amount (create and edit) | ✅ |
| Escrow funds exactly the agreed amount | ✅ |
| A creator's milestones cannot exceed their agreed amount | ✅ |
| Milestones cannot exceed the campaign budget | ✅ |
| Release names one approved, funded, unpaid milestone | ✅ |
| Release pays net of the fee withheld at funding | ✅ |
| Last milestone sweeps the remainder — no stranded paise | ✅ |
| No campaign completes with held escrow or an open dispute | ✅ |
| Every resubmission is an immutable version | ✅ |
| Reviews require a COMPLETED campaign and a RELEASED escrow | ✅ |
| Only settled outcomes move reputation | ✅ |
| Rebooking requires a real prior completed deal | ✅ |

**Closed since this was written.** §4's sum-equals-contract invariant is now
enforced by a `READY_TO_FUND` check at the moment money is about to move,
rather than on every save — which would have refused to store a campaign
halfway through being planned. `GET /wallet/escrow/ready` returns the reasons a
deal is not fundable, and `fundEscrow` calls the same function, so the button
and the guard cannot disagree. Funding also now requires an accepted offer:
without one the brand was picking an arbitrary number, which is what the
negotiation flow exists to replace. 11 live assertions.

---

## §84 — Fake features: removed or gated

23 screens sit behind `lib/features.ts`, each stating plainly why it is off:
AI (×2), tax centre, integrations, leaderboard, achievements, wrapped,
competitor analysis, hashtag research, growth tracker, social analytics,
revenue analytics, content performance, campaign analytics, deal tracker, brand
directory, saved content, mock milestones/reviews/proposals/CRM, contract
create, invoice create.

The security screen was rewritten: it had a security score of 95, three
invented signed-in devices, four fabricated login attempts and a 2FA toggle
defaulting to on. The one page whose job is telling the truth about account
safety was the biggest lie in the product.

**52 screens still contain a `notReady` control**, 124 controls in all. 39 of
those screens sit behind a gate; **13 are reachable**, carrying 23 live
controls: activity-timeline, audit-logs, campaign-apply, campaign-detail,
campaign-marketplace, contract-detail, help-center, invoice-detail, invoices,
media-kit, payouts, search, support. Counted, not estimated, and the reachable
figure is the one that matters — a gated control is honest, a reachable one is
a dead button.

---

## §93 — Blockers, exactly

### Cannot be resolved by writing code

| # | Blocker | What it needs |
|---|---|---|
| 1 | **No payment has ever executed against Cashfree.** The adapter's request shapes have never been sent to their API, and no real webhook has ever been received. A contract review against the published docs found five defects that would each have failed the first call — see docs/PAYMENTS.md — now fixed but themselves unverified. | Sandbox credentials + a public HTTPS webhook URL. `scripts/verify-cashfree.ts` refuses to run without them rather than simulating a pass. |
| 2 | **Checkout sheet missing.** Cashfree returns a `payment_session_id` only their native SDK can open — no hosted URL. The SDK cannot run in Expo Go or be tested without credentials. | Credentials + a dev build. Or a decision to use Cashfree's payment-links API instead, which returns an openable URL and avoids the native SDK — fewer dependencies, worse checkout. That trade is the owner's to make. |
| 3 | **Nothing is deployed.** No staging, no production, no CD, no secret store. | A host and an account. Runbook and required environment: [LAUNCH.md](LAUNCH.md) §3. |
| 4 | **Repo on one disk.** Only remote is a bare repo on the same machine. | `gh auth login` — interactive, cannot be run from here. Secret scan is clean; the push is ready. |
| 5 | **No mobile build.** `app.json` has no `extra.eas.projectId`, so the app cannot be built for either store, and push cannot be registered. | `eas init` — interactive. `eas.json` now sets `EXPO_PUBLIC_API_URL` per profile, which it did not: every build fell back to the production host. |
| 6 | **No error monitoring or metrics scrape.** `sentry.reporter.ts` is written and waiting on a DSN. | Accounts. |
| 7 | **Nothing has been seen on a device.** 13 screens were built this session and verified only at the data layer. | The owner's phone. |

### Deliberately not built

Per §85's own dependency rule, and stated rather than quietly skipped:

**AI (§43–49), agencies and organizations (§35–36), subscriptions and billing
(§50–51), referrals (§52), CRM beyond saved creators (§34), calendar (§37),
tasks (§38), the admin platform (§56), support tickets (§57), analytics
(§59), i18n (§67), the design system (§64–65), accessibility (§66), load
testing (§82), and the web application (§62).**

23 schema models have no code behind them, and they are almost exactly this
list. §85 says never build AI, analytics or automation before the deal system
is complete. The deal system reaches funding and stops there, because of
blocker 1. Building an admin platform or an AI matcher on top of a payment path
that has never moved a rupee would be feature sprawl by §86's own test.

---

## §94 — Dependency plan

Ordered so that each step is only started when the thing below it is real.

**Gate 0 — unblock (owner, not code)**
1. GitHub remote. One command, and it is the only protection against losing all of this.
2. Cashfree sandbox credentials + staging URL → run `verify-cashfree.ts` end to end.
3. Decide: native SDK checkout vs payment links.

**Gate 1 — money proven (then, and only then, this is a product)**
4. Checkout sheet, wired into the pending-payment state that already exists and is tested.
5. One real sandbox deal: order → checkout → webhook → FUNDED → release → payout.
6. Deploy staging; point the app at it; open it on a phone.

**Gate 2 — the deal system finished**
7. "Ready to fund" check closing the milestone-sum invariant properly.
8. Contract lifecycle: e-signature or an explicit decision not to have one.
9. Push notifications (needs a device to verify).
10. Google sign-in (needs keys).

**Gate 3 — operations**
11. Admin platform for disputes, refunds and verification — currently a CLI.
12. Support tickets. Off-machine backup schedule. Monitoring and alerts.

**Gate 4 — scale surface**
13. Organizations, teams, tenant isolation tests.
14. Web application.
15. CRM beyond saved creators.

**Gate 5 — only with data to work on**
16. Analytics, then AI matching, then pricing.

---

## What was actually delivered

Negotiation as objects · reconciliation across contract/escrow/milestones ·
immutable deliverable versions with per-version verdicts · application
lifecycle · mutual reviews gated on paid deals · a creator score from settled
outcomes with a published formula · saved creators and rebooking · a financial
centre that owns no state · a deal timeline that owns no state · deal emails on
eight events · a shareable payment receipt · a deal one-pager · a public
creator card that the creator cannot write · brief templates · server-side
discovery filters · MinIO and Mailpit so storage and email run the production
code path locally · staff operations runbook · legal drafts.

Money bugs found and fixed: a payout that failed asynchronously lost the
creator's money; any brand could fund another brand's campaign; any user could
be named as payee without applying; a dispute award desynced the wallet cache;
release compared against gross rather than net; a webhook could fund an escrow
for an amount it never agreed.

---

## The funding and payout lifecycle — closed on our side

The previous revision listed "no payment has ever executed" as blocker 1 and
left it there. That conflated two different things, and only one of them needs
a credential.

**What needed credentials and still does:** whether Cashfree accepts our
request shapes, and whether their real webhooks look like the ones we parse.
Untested. Unchanged.

**What did not, and had been left untested anyway:** everything on our side of
that boundary. The e2e provider stub's `verifyWebhook` threw, so the suite
funded escrows by calling `ledger.post()` itself — meaning signature
verification, event normalisation, the amount check, the escrow transition and
the notifications were covered by unit tests with a mocked Prisma and by
nothing else. The HMAC that is the *only* authentication on an
unauthenticated, money-moving endpoint had no test at all.

That is now driven end to end. `MockPaymentProvider` records the orders the
application asks for and builds Cashfree-shaped webhooks from them, signed with
the documented scheme, so the real `CashfreeProvider.verifyWebhook`
authenticates them. Only the outbound HTTP call is replaced; the security
boundary is not. 30 e2e cases across funding and payout.

Four defects it surfaced, all of the same kind — a system claiming money had
moved before it had:

| | |
|---|---|
| The creator was told "₹X is being held for you" when the *order* was created, against a `PENDING_PAYMENT` row | An abandoned checkout told a creator to start work |
| The audit wrote `escrow.funded` at the same moment | The record you would open to investigate a payment dispute asserted money had arrived |
| The payout `Transaction` was written `COMPLETED` when Cashfree *accepted* the transfer | A queue acknowledgement read as a settlement; the `Withdrawal` beside it correctly said `PENDING`, so one payout read as two different things |
| `payment.failed` shared a branch with `payout.failed` | A failed escrow payment looked for a withdrawal, found none, did nothing — the brand sat on "waiting for payment" forever |

And one that was never a false claim, only a silent hole: the webhook checked
the paid amount against the escrow but not the **currency** — and the currency
selects the ledger account. A USD event would have credited a USD `ESCROW_HELD`
account, marked the INR escrow `FUNDED`, and left the INR books short by the
whole charge with no posting to explain it.

`scripts/verify-payment-flow.ts` asserts the narrower thing that matters on a
running server: **nothing can reach `FUNDED` without a payment.** With no
credentials it proves the server fails closed — 503, not a quiet success — and
prints the rest as BLOCKED.

---

## The honest summary

The spine is real and well tested. The product cannot take a rupee. Those two
facts are not in tension — the second is a credential away, and until that
credential exists, everything built on top of it is unverified by definition.

**Do not read the test count as readiness.** 633 passing tests, 44 e2e and 311
live assertions say the code does what it claims *up to the provider boundary*.
What happens past that boundary has never been observed, and no amount of
testing on this side of it will change that.

What has changed since the first revision is where that boundary sits. It used
to sit at "an escrow row was created"; everything after it was unverified. It
now sits at Cashfree's own API. That is a real narrowing, and it is not the
same thing as being able to take a rupee.
