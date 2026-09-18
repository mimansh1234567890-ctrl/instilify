# Instilify — production readiness matrix

**Date:** 14 September 2026 · **Baseline:** `docs/BACKEND_READINESS_AUDIT.md` (`d5bbe0b`) · **Changes since that audit:** none — HEAD was still `d5bbe0b` and the tree was clean when this pass began.

Colours mean one thing only: **GREEN** = proven by code *and* an automated test. **YELLOW** = implemented and reasoned, not proven end to end. **RED** = never executed. No subjective scoring.

---

## 1. The matrix

| Area | Status | Evidence | Unverified? | Blocker? | Action |
|---|---|---|---|---|---|
| Authentication | 🟢 | 12 auth routes; `hostile-auth`, `two-factor`, `recovery-codes`, `sessions`, `step-up` e2e | no | no | — |
| Authorization (routes) | 🟢 | 310/336 routes guarded; the other 26 each verified individually in the audit | no | no | — |
| Authorization (object-level) | 🟢 | `idor-money` proves a stranger cannot release, read or list another party's escrow; 404-not-403 convention throughout | no | no | — |
| Organizations / teams | 🟡 | `organizations.e2e-spec.ts` passes | scope trace not exhaustive | no | §11 P1 |
| Agency representation | 🟡 | `agency.e2e-spec.ts`; scopes enforced server-side | route-by-route scope trace not done | no | §11 P1 |
| Campaigns → offers → contracts | 🟢 | `deal-loop`, `offers`, `proposals`, `milestone-transitions` | no | no | — |
| Messaging | 🟢 | `assertMember` on every read/write; gateway authorises each handler | no | no | fixed in `d5bbe0b` |
| Notifications | 🟢 | recent commits closed the "only speaks on success" class | no | no | — |
| **Checkout** | 🟡 | `checkout.e2e-spec.ts`; signed link | request shape never sent to Cashfree | no | runbook §5.1–5.2 |
| **Provider call (PG)** | 🔴 | `CashfreeProvider` bound as `PAYMENT_PROVIDER`; `CASHFREE_CLIENT_ID` **empty** | **never executed** | **YES** | runbook §4 |
| Webhook verification | 🟢 | real `verifyWebhook` runs in e2e; scheme matches official docs exactly (§2 below) | provider's own signature never seen | no | runbook §5.4 |
| Webhook idempotency / replay | 🟢 | duplicate, racing duplicate, replay, tampered body, no signature, malformed JSON — all covered | no | no | — |
| Escrow state machine | 🟢 | `FUNDED` only on webhook; conditional claim; failure leaves the row payable again | no | no | — |
| Ledger | 🟢 | double-entry, immutable, BigInt paise, 18 invariants, nightly sweep, `GET /reconciliation` | no | no | — |
| Release | 🟢 | per-milestone; concurrent release proven at 2 and at 5 simultaneous | no | no | — |
| **Withdrawal concurrency** | 🟢 | **newly proven this pass** — two simultaneous full-balance withdrawals, one wins | no | no | test added |
| **Payout (provider)** | 🔴 | `CashfreePayoutsService` written; same missing credentials | **never executed** | **YES** | runbook §5.7 |
| Payout lifecycle (internal) | 🟢 | settlement, redelivery, failure, credit-back, reversal, unmapped events — 19 cases | no | no | — |
| Refunds | 🟢 | `refund-lifecycle`, `refunding-a-cancelled-deal`, concurrent refund covered | no | no | — |
| Disputes | 🟢 | `dispute-resolution`; TDS withheld, fee forfeited | concurrent resolution untested | no | §3 P3 |
| Tax (TDS/GST) | 🟡 | withheld across release, cancel and dispute; `TdsRecord` per deduction | threshold interpretation | no | needs a CA |
| Data integrity | 🟢 | conditional claims, row-locking `postIfSufficient`, unique webhook `(provider,eventId)` | no | no | — |
| Privacy | 🟡 | `privacy-preferences` e2e; PAN encrypted at rest under its own key | field-level response audit not done | no | §3 P2 |
| Observability | 🟡 | request ids, Prometheus (token-guarded), nightly integrity sweep | `SENTRY_DSN` unset | no | set the DSN |
| Database | 🟢 | 54 migrations, FKs, unique constraints, partial indexes where a nullable column defeats a plain one | no | no | — |
| Tests | 🟢 | 118 suites / 1,905 unit + 50 e2e specs | no | no | — |
| **Deployment** | 🔴 | `render.yaml`, `vercel.json`, `Dockerfile`, `eas.json` all present | nothing deployed | **YES** | pick a host |
| Mobile store build | 🔴 | EAS `projectId` absent | app cannot be built for stores | **YES** | create an EAS project |
| Legal | 🔴 | `docs/legal/` drafts | grievance officer must be a named person (IT Rules 2021) | **YES** | owner |

**Four RED blockers. None of them is code.**

---

## 2. External verification matrix

The table the whole document exists for: what can be proven from this repository, and what cannot be proven without a real external system.

| Capability | Code | Automated test | Real provider |
|---|---|---|---|
| Order/checkout creation | ✅ written | ✅ against a mock | ❌ **never** |
| Payment (success) | ✅ | ✅ signed mock | ❌ **never** |
| Payment (failed / cancelled / expired) | ✅ | ✅ failure path, re-payable row | ❌ **never** |
| Webhook signature verification | ✅ | ✅ **real verifier**, mock-signed payloads | ❌ never seen a Cashfree signature |
| Webhook duplicate / replay / race | ✅ | ✅ | n/a |
| Escrow funding | ✅ | ✅ | ❌ never funded by real money |
| Release | ✅ | ✅ incl. concurrency | n/a — internal |
| Withdrawal reservation | ✅ | ✅ incl. concurrency | n/a — internal |
| Beneficiary creation | ✅ written | ⚠️ boundary only | ❌ **never** |
| Payout transfer | ✅ written | ⚠️ boundary only | ❌ **never** |
| Payout settlement webhook | ✅ | ✅ | ❌ never seen a real one |
| Refund | ✅ | ✅ | ❌ **never** |
| Reconciliation | ✅ | ✅ 18 invariants nightly | n/a — internal |

**Read the last column.** Everything internal is proven. Everything that crosses the boundary is not, and one missing credential is why.

---

## 3. Remaining risks, by priority

| | Risk | Class |
|---|---|---|
| **P0** | Provider and payout calls never executed — `CASHFREE_CLIENT_ID` empty | OPERATIONS |
| **P0** | No public HTTPS origin, so the webhook has never been delivered — blocks the above | OPERATIONS |
| **P0** | EAS `projectId` absent — no store build possible at all | OPERATIONS |
| **P1** | `CASHFREE_API_VERSION` defaults to `2023-08-01`; current is `2026-01-01` — see §4 | **DECISION, before the first call** |
| **P1** | `SENTRY_DSN` unset — production errors reach logs only | OPERATIONS |
| **P1** | Agency/representation scopes not traced route by route | BACKEND AUDIT |
| **P2** | Privacy: no field-level audit of what each response exposes | BACKEND AUDIT |
| **P2** | s.194-O threshold interpretation | PRODUCT DECISION (a CA) |
| **P3** | Concurrent dispute resolution untested — idempotency keys make it *likely* safe, unproven | TESTING |
| **P3** | Grievance officer must be a real named person | LEGAL |

---

## 4. The one decision to make before the first real call

`cashfree.provider.ts:198` sends `x-api-version: 2023-08-01`.

Checked against Cashfree's published documentation on 14 Sep 2026: current is **`2026-01-01`**; `2023-08-01` is listed among *previous* versions. Base URLs, webhook headers, the signature scheme and the Payouts v2 endpoints were all checked against the same source and are **correct as written**.

This default was deliberately left rather than bumped, because a version change alters response shapes. That reasoning holds — but the decision has to be *made* rather than discovered by the first failing call. `docs/CASHFREE_SANDBOX_VERIFICATION.md` §2 has both options.

---

## 5. What changed in this pass

- **One test added.** Two simultaneous full-balance withdrawals; one wins, one is refused, the balance is spent exactly once. Releases already proved this shape at 2 and 5 concurrent requests; withdrawals — where money leaves the platform rather than moving inside it — had only a sequential test.
- **A near-miss worth recording.** The first version of that test asserted one `Withdrawal` row and got two. That looked like a defect for about a minute. It is not: a refused withdrawal keeps its row and marks it `FAILED`, because the row id **is** the ledger idempotency key and reusing it must stay impossible. The code says so at `wallet.service.ts:1598-1606`. The test was corrected to assert the real invariant — one `PENDING`, one `FAILED`, balance spent once — rather than the one that would have been convenient.
- **Two documents**: this matrix and the Cashfree runbook.
- **No UI was touched.**

---

## 6. Top 10 remaining actions

1. Obtain Cashfree **sandbox** credentials and run `scripts/verify-cashfree.ts`. Still the single highest-value action on this project.
2. Deploy somewhere with a public HTTPS origin so the webhook can be delivered — unblocks (1).
3. Decide `CASHFREE_API_VERSION` (§4) **before** (1), not during it.
4. Create the EAS project and set `projectId`.
5. Set `SENTRY_DSN`.
6. Trace agency representation scopes route by route; write the e2e cases that pin them.
7. Field-level privacy pass over API responses.
8. Name a grievance officer.
9. Get the s.194-O threshold question answered; close `thresholdCrossings`.
10. Add a concurrent dispute-resolution test.

Items 1–5 and 8 are not engineering. That is the honest shape of what is left.
