# Instilify — Final Audit and Dependency Plan

**Date:** 15 August 2026 · **HEAD:** `81cf701`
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
| Mobile screens | 102 |
| …calling the API | 31 |
| …behind an honest "not built" gate | 23 |
| …still containing a `notReady` control | 56 |
| Web screens | 3 |
| Server modules | 28 |
| HTTP routes | 108 |
| Schema models | 52 |
| …touched by server code | 29 |
| …untouched | 23 |
| Unit tests | 572 |
| e2e tests | 13 |
| Live verification assertions | 254 |

Live assertions: 61 journey · 106 UI contract · 26 creator card · 20 document ·
9 email · 9 infrastructure · 7 discover · 5 payment state · 11 receipt.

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

**56 screens still contain a `notReady` control.** That number has not fallen
and is not reported as though it has.

---

## §93 — Blockers, exactly

### Cannot be resolved by writing code

| # | Blocker | What it needs |
|---|---|---|
| 1 | **No payment has ever executed.** Cashfree adapter, webhook verification and payout code are written and never run. | Sandbox credentials + a public HTTPS webhook URL. `scripts/verify-cashfree.ts` refuses to run without them rather than simulating a pass. |
| 2 | **Checkout sheet missing.** Cashfree returns a `payment_session_id` only their native SDK can open — no hosted URL. The SDK cannot run in Expo Go or be tested without credentials. | Credentials + a dev build. Or a decision to use Cashfree's payment-links API instead, which returns an openable URL and avoids the native SDK — fewer dependencies, worse checkout. That trade is the owner's to make. |
| 3 | **Nothing is deployed.** No staging, no production, no CD, no secret store. | A host and an account. |
| 4 | **Repo on one disk.** Only remote is a bare repo on the same machine. | `gh auth login` — interactive, cannot be run from here. Secret scan is clean; the push is ready. |
| 5 | **No mobile build.** `app.json` has no `extra.eas.projectId`. | `eas init` — interactive. |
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

## The honest summary

The spine is real and well tested. The product cannot take a rupee. Those two
facts are not in tension — the second is a credential away, and until that
credential exists, everything built on top of it is unverified by definition.

**Do not read the test count as readiness.** 572 passing tests and 254 live
assertions say the code does what it claims *up to the provider boundary*. What
happens past that boundary has never been observed, and no amount of testing on
this side of it will change that.
