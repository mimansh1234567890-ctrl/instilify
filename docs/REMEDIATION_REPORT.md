# Instilify — Red Team Remediation Report

**Date:** 11 August 2026 · **Baseline:** `662c71b` (NO-GO, 46/100)
**After remediation:** 327 unit tests · 13 e2e · lint 0 errors · both projects typecheck

Every finding below was re-verified against the code before being touched, and
every fix was proven by re-running the original attack against a live server on
an isolated database. Findings that could not be executed are still marked
**BLOCKED/UNVERIFIED** — none were converted to PASS.

---

## RT-P0-1 · Cross-tenant milestone leak — **FIXED**

| | |
|---|---|
| **Original** | `GET /campaigns/:id` scoped `applications` and blanked `escrows` for non-owners but returned `milestones` unfiltered — any authenticated caller with a campaign id read a competitor's milestone titles, amounts, stage, assigned creator and deliverable URL |
| **Fix** | Milestones filtered to the caller's own; owner sees all. The dedicated `GET /campaigns/:id/milestones` already enforced this — the two now agree |
| **Files** | `server/src/campaigns/campaigns.service.ts` (`findById`) |
| **Database / API** | No changes — response shape narrows for unauthorised callers only |
| **Security** | Closes a confidentiality failure; the deliverable URL could be a signed storage link, so the leak potentially extended to the file |
| **Regression tests** | 3 in `object-authz.spec.ts`: owner sees all, outsider sees `[]` and no URL substring, assigned creator sees only their own |
| **Attack re-run** | Outsider: `milestones: []`, deliverable URL appears **0** times; owner still sees 1; assigned creator sees 1 |
| **Status** | **FIXED** |

## RT-P0-2 · Single-disk repository — **BLOCKED**

`BLOCKED — GITHUB AUTHENTICATION REQUIRED.`

Secret scan re-run and clean: no `.env` is tracked, none has ever been added in
history, and no live-shaped secret (`sk_live`, `whsec_…`, PEM, populated
`CASHFREE_CLIENT_SECRET`) appears in any tracked file. The push is ready and
blocked only on an interactive login this environment cannot perform.

**Exact action required:**
```bash
gh auth login                     # currently: "token in keyring is invalid"
gh repo create instilify --private --source=. --remote=origin --push
```
Clean-clone verification (`clone → install → typecheck → test → build`) is
**UNVERIFIED** until the remote exists.

---

## RT-P1-1 · Phantom `PENDING` withdrawals — **FIXED**

| | |
|---|---|
| **Original** | The `Withdrawal` row was created before `postIfSufficient`. A refused balance left it `PENDING` for ever with no ledger posting and no provider call. 18 such rows after the concurrency run; a single user typing too large a number created one |
| **Fix** | `postIfSufficient` wrapped; on failure the row is marked `FAILED` with `failedReason`, then the error rethrows |
| **Why not "create it later"** | The withdrawal id **is** the idempotency key (`withdrawal:${id}`), which is what stops a retry posting twice. Moving the create after the check would have destroyed that. The brief explicitly permits the `FAILED` transition, and the row is kept so its id can never be reused |
| **Files** | `server/src/wallet/wallet.service.ts` (`requestPayout`) |
| **Database** | None — uses existing `status` / `failedReason` |
| **Preserved** | Double-entry ledger, atomic posting, idempotency, concurrency protection all untouched |
| **Regression test** | `wallet.service.spec.ts` — asserts the row is marked `FAILED` with the reason, never left `PENDING` |
| **Attack re-run** | Single over-balance payout → `400 Insufficient balance`; **PENDING 0 → 0**, FAILED 1 with reason recorded |
| **Concurrency re-run** | 20 concurrent over-balance payouts → 20 × 400, **PENDING = 0**, FAILED = 21, ledger nets to **0** |
| **Status** | **FIXED**, with the previously-passing concurrency behaviour preserved |

## RT-P1-2 · Cashfree unverified — **UNVERIFIED**

`UNVERIFIED — CASHFREE CREDENTIALS REQUIRED.`

The adapter exists behind the `PaymentProvider` interface with no business
logic coupled to it, credentials are server-side only, and the paise⇄rupee
conversion is pinned by tests including values a float would round. **No call
has been made to Cashfree.** Order creation, webhook signature verification,
idempotency, refunds, transfers and reconciliation remain unexecuted.

Not marked fixed. `docs/PAYMENTS.md` lists the exact sandbox sequence to run.

## RT-P1-3 · Nothing deployed — **BLOCKED**

`BLOCKED — DEPLOYMENT TARGET AND CREDENTIALS REQUIRED.`

No staging environment, no public HTTPS endpoint, therefore no webhook URL —
which is also what blocks RT-P1-2. Requires an account and a hosting decision;
it is not an engineering task that can be completed here.

---

## RT-P2-1 · `trust proxy` unset — **FIXED**

| | |
|---|---|
| **Original** | Unset, so behind a load balancer every user resolves to the balancer's IP: one shared rate-limit bucket, and `lastLoginIp` recording the proxy |
| **Fix** | `TRUSTED_PROXY_HOPS` (default `0`) sets a **hop count**, never `true` |
| **Why a count** | `trust proxy: true` makes Express believe the left-most `X-Forwarded-For` entry, which the *client* writes — anyone could forge an IP and mint a fresh rate-limit bucket per request. A count takes the Nth address from the right, which only our own infrastructure controls |
| **Files** | `server/src/main.ts`; documented in `.env` / `.env.example` |
| **Attack re-run** | Forged `X-Forwarded-For` still shares the bucket (401, no reset) |
| **Status** | **FIXED** for direct exposure and configurable for a real deployment. Multi-user-behind-one-proxy behaviour is **UNVERIFIED** until a proxy exists (RT-P1-3) |

## RT-P2-2 · `ProviderNotConfiguredError` → 500 — **FIXED**

| | |
|---|---|
| **Original** | A missing credential surfaced as `500 Something went wrong on our end` and was reported to error monitoring as a server fault |
| **Fix** | Mapped to **503** with a safe message, `report: false`. Deliberately narrow — only this error type |
| **Files** | `server/src/observability/all-exceptions.filter.ts` |
| **Regression tests** | 503 + not reported; **and** a genuine provider failure (`Error('cashfree returned 502')`) still returns 500 **and is** reported |
| **Attack re-run** | Payout reaching an unconfigured provider → **503**, "not configured"; server-fault log lines: **0** |
| **Status** | **FIXED** |

## RT-P2-3 · No per-account login lockout — **FIXED**

| | |
|---|---|
| **Original** | Global per-IP throttling only; one account could be ground down from many addresses — how credential stuffing works |
| **Fix** | Redis-backed per-account counter: 10 failures in 15 minutes → 15-minute lock. Cleared on success |
| **Enumeration** | A locked account returns the **identical** message and status as a wrong password; failures are counted for unknown emails too, so probing a non-existent account is not cheaper |
| **No permanent lockout** | The window expires by itself — a permanent lock would hand an attacker a denial-of-service against any account whose email they know |
| **Distributed** | Redis, so it holds across instances and survives restart |
| **Files** | `server/src/auth/auth.service.ts` |
| **Regression tests** | 5: locks after repeated failures, identical message when locked, counts unknown emails, clears on success, **locks per account so one victim does not lock another** |
| **Attack re-run** | 11 failures → correct password refused with `401 Incorrect email or password`; a different account still logs in (**200**) |
| **Status** | **FIXED** |

---

## RT-P3-1 · Sub-paise payout rounding — **FIXED**

| | |
|---|---|
| **Original** | `0.5` passed the `> 0` guard and `Math.round` made it 1 paise — money input silently rounded |
| **Fix** | `Number.isInteger` guard; `BigInt(amount)` directly, no rounding anywhere in the path |
| **Files** | `server/src/wallet/wallet.service.ts` |
| **Regression tests** | `0.5 / 0.1 / 0.99 / 1.005` rejected **and nothing written**; `1 / 10 / 100 / 5000 / 500000` still accepted |
| **Attack re-run** | All three fractional amounts → `400 Amount must be a whole number of paise`; PENDING rows unchanged at 0 |
| **Status** | **FIXED** |

---

## Preserved controls — re-verified, none regressed

Garbage JWT → 401 · mass-assignment `role` → 400 · forged `X-Forwarded-For` →
no fresh bucket · 20 concurrent payouts → no double payout, ledger 0 ·
cross-tenant dispute/conversation/milestone-endpoint/escrow → all refused ·
full suite 327 unit + 13 e2e green, lint 0 errors.

No test was deleted or weakened. Two existing assertions changed only because
behaviour legitimately changed and the new behaviour is stricter.

---

## Score

| | Before | After |
|---|---:|---:|
| P0 | 2 | **1** (repo remote, blocked on login) |
| P1 | 3 | **2** (Cashfree unverified, nothing deployed) |
| P2 | 3 | **0** |
| P3 | 1 | **0** |
| Overall | 46 | **63** |

Movement came from authorization (62 → 88), wallet (68 → 90), authentication
(82 → 90) and observability (62 → 78). Payments (30) and webhooks (25) are
unchanged, because no payment has been executed.

---

# NO-GO

- **P0 = 1** — the repository still exists on one disk. Blocked on `gh auth login`.
- **P1 = 2** — Cashfree has never run; nothing is deployed.
- **Critical payment flow: UNVERIFIED.**

Every finding that was fixable in this environment is fixed and proven. The
three that remain each need an account, a credential or a hosting decision —
none is engineering work, and none may be called PASS without evidence.
