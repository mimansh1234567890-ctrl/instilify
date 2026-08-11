# Instilify — Extreme Red Team Report

> **Superseded in part.** A remediation pass on 11 Aug 2026 fixed RT-P0-1,
> RT-P1-1, RT-P2-1, RT-P2-2, RT-P2-3 and RT-P3-1, each re-verified by re-running
> the original attack. RT-P0-2, RT-P1-2 and RT-P1-3 remain open and blocked on a
> credential or a hosting decision. Verdict is still **NO-GO**; score 46 → 63.
> See `docs/REMEDIATION_REPORT.md`. The findings below are preserved as the
> original evidence.

**Commit:** `662c71b` · **Branch:** `main` · **Date:** 11 August 2026
**Target:** isolated `instilify_e2e` database — dev data was never attacked
**Code modified during this pass:** none (`git status` clean throughout)

**Baseline:** Node 25.6.0 · Nest 11.1.28 · Prisma 6.19.3 · PostgreSQL 16.14 ·
Redis 7.4.10 · 78 routes · 315 unit tests · 13 e2e

---

# Executive Summary

The money paths held under direct attack. Twenty concurrent releases of the
same escrow produced **exactly one** release; twenty concurrent payouts of a
full balance produced **no double payout**; the ledger summed to zero after
every attack. JWT forgery failed four ways, mass assignment was rejected at the
DTO on every mutation tried, and rate limiting could not be bypassed with
forged forwarding headers.

Two new defects were found. One is a **cross-tenant data leak**: any
authenticated user who has a campaign id — and ids are discoverable from the
public campaign list — can read that campaign's milestones, including amounts
and an unreleased deliverable URL. The other is a **money-domain data integrity
bug**: a refused payout leaves a permanent `PENDING` withdrawal row that has no
ledger posting and will never resolve.

Neither creates or destroys money. Both are real.

**Verdict: NO-GO.** Detail at the end.

---

# Attack Surface

78 HTTP routes, one websocket gateway, one provider webhook. Tested against a
live server with real Postgres and Redis. Not reachable in this environment:
Cashfree (no credentials), AI (no key, no endpoints), queues (none exist), web
app (one static marketing route), mobile release builds (no EAS project).

---

# Critical Findings (P0)

## RT-P0-1 · Cross-tenant milestone leak via campaign detail

- **Category:** Authorization / IDOR
- **File:** `server/src/campaigns/campaigns.service.ts` — `findById`
- **Endpoint:** `GET /api/campaigns/:id`
- **Table:** `Milestone`

**Problem.** `findById` filters `applications` to the caller's own and blanks
`escrows` for non-owners, but returns **`milestones` unfiltered**.

**Reproduction.**
1. Brand A owns campaign `rt-camp` with a milestone.
2. Brand B (unrelated account) requests `GET /api/campaigns/rt-camp`.
3. Brand B receives:

```json
{"title":"Q4 exclusive reel","amount":475000,"status":"SUBMITTED",
 "deliverableUrl":"https://private.example.com/unreleased-asset.mp4",
 "creatorId":"7a31fe70-…"}
```

**Expected.** Milestones scoped like applications and escrows.
**Actual.** Full milestone list to any authenticated caller.

**Why it matters.** A competitor learns what a brand is paying for, how much,
what stage it is at, which creator is on it, and gets a URL to an unreleased
asset. If that URL is a signed storage link, the leak extends to the file
itself. Campaign ids are not secret — `GET /api/campaigns` lists them.

**Evidence that the control exists elsewhere.** The dedicated endpoint
`GET /api/campaigns/:id/milestones` correctly answers **404** to the same
attacker. The control was written in the milestones module and never applied to
the campaign-detail `include` — the two disagree.

**Severity.** P0 by the rubric supplied ("cross-tenant data leak"). It moves no
money and is not an auth bypass; it is a confidentiality failure.

## RT-P0-2 · Repository exists on one disk *(carried, unchanged)*

Working tree in an IDE scratch directory; only remote is a bare repo on the
same disk. Secret scan clean; blocked solely on an interactive `gh auth login`.

---

# High Findings (P1)

## RT-P1-1 · Refused payouts leave permanent phantom `PENDING` withdrawals

- **File:** `server/src/wallet/wallet.service.ts` — `requestPayout`
- **Endpoint:** `POST /api/wallet/payout`
- **Table:** `Withdrawal`

**Problem.** The `Withdrawal` row is created *before* `postIfSufficient`. When
the balance check fails, the exception propagates and the row is orphaned in
`PENDING` with no ledger posting and no provider call. Nothing cleans it up.

**Reproduction (no concurrency needed).**
1. Creator has 1,900,000 paise available.
2. `POST /wallet/payout {"amount": 999999999}` → `400 Insufficient balance`.
3. `Withdrawal` count grows by one; that row is `PENDING` forever.

**Evidence.** After the concurrency run: 22 withdrawal rows, 8 withdrawal
postings, and **18 `PENDING` rows with no posting at all**.

**Why it matters.** No money is created or lost — the balance was intact and
the ledger summed to zero. But `Withdrawal` is the operator's view of payouts
in flight. Eighteen fabricated pending payouts would be shown to support,
counted by any reconciliation that sums pending withdrawals, and surfaced to a
creator as "your payout is processing" for something that never happened. It is
trivially reachable by one user typing too large a number.

## RT-P1-2 · Cashfree has never been executed *(carried)*

`BLOCKED — CASHFREE TEST CREDENTIALS REQUIRED.` Marked **UNVERIFIED**, not pass.

## RT-P1-3 · Nothing is deployed *(carried)*

No staging, no secret store, no public webhook URL — which is also what blocks
RT-P1-2.

---

# Medium Findings (P2)

## RT-P2-1 · `trust proxy` unset — one shared rate-limit bucket behind a load balancer

Header spoofing did **not** bypass the limiter, but only because `req.ip` is the
socket address. Behind a real proxy every user resolves to the balancer's IP, so
all users share one 120/min bucket and a single noisy client can lock everyone
out. `lastLoginIp` would also record the proxy.
**Evidence:** 120 × 401 then 20 × 429; `X-Forwarded-For` / `X-Real-IP` all 429.

## RT-P2-2 · `ProviderNotConfiguredError` returns 500 on money endpoints

A missing credential surfaces as `500 Something went wrong on our end` and is
reported to error monitoring as a server fault. Arguably ours to own, but it is
a 500 on `POST /wallet/payout` and indistinguishable from a real defect in
alerting. **Evidence:** `ProviderNotConfiguredError: cashfree is not configured`
→ HTTP 500.

## RT-P2-3 · No per-account login lockout

120 attempts/minute against a known email, global bucket only. Throttling exists
and works; account-level lockout and per-IP granularity do not.

---

# Low Findings (P3)

## RT-P3-1 · Sub-paise payout amounts are silently rounded up

`POST /wallet/payout {"amount": 0.5}` passes the `> 0` guard and
`BigInt(Math.round(0.5))` becomes 1 paise. `money.ts` deliberately rejects
sub-paise elsewhere; `requestPayout` does not. It also creates a withdrawal row
(see RT-P1-1).

---

# Passed, with evidence

| Test | Result |
|---|---|
| 20 concurrent full releases of one escrow | 1 × 201, 19 × 400; `releasedAmount` 1,900,000 exactly; ledger 0 |
| 20 concurrent payouts of full balance | no double payout; balance intact; ledger 0 |
| JWT `alg=none` | 401 |
| JWT role escalated to SUPER_ADMIN | 401 |
| JWT `sub` swapped | 401 |
| Garbage token | 401 |
| Mass assignment: `brandId`, `acceptedCount`, `budgetSpent` | 400 at DTO |
| Mass assignment: `role`, `verified`, `passwordHash` | 400 at DTO |
| Cross-tenant dispute read / history / withdraw / file | 404 ×4 |
| Cross-tenant conversation messages | 404 |
| Cross-tenant `GET /campaigns/:id/milestones` | 404 |
| Cross-tenant milestone approve / submit | 403 ×2 |
| Cross-tenant escrow release | 403 |
| Cross-tenant dispute resolve | 403 |
| Campaign detail: applications & escrows for outsider | `0` and `[]` |
| Wallet escrows list for outsider | `[]` |
| Negative and zero payout amounts | 400 ×2 |
| Rate limit + forged forwarding headers | 429, no bypass |

---

# Blocked — cannot be tested here

| Area | Blocker |
|---|---|
| §15 Cashfree end-to-end | `BLOCKED — CASHFREE TEST CREDENTIALS REQUIRED` |
| §10/§14 real webhook signature, replay, ordering | Same |
| §20 AI red team | No key; no AI endpoints exist |
| §24 Mobile release-build secrets | No EAS project id |
| §25 Web security | Web is one static marketing route |
| §28 Queue failure | No queues exist |
| §31 Load at 1k+ users | No deployed environment |
| §26/§27 DB & Redis failure injection | Requires an environment to fail safely |

These are **UNVERIFIED**, not passing.

---

# Scores

| Area | Score | Basis |
|---|---:|---|
| Authentication | 82 | Forgery, replay and brute force all held; no MFA, no account lockout |
| Authorization | 62 | Every mutation held; one confidentiality leak (RT-P0-1) |
| API Security | 78 | Mass assignment and malformed input handled; 500s on provider absence |
| Database | 80 | Indexed, bounded, conditional claims held under concurrency |
| Financial Integrity | 88 | Ledger summed to zero after every attack; no money created or destroyed |
| Payments | 30 | Provider never executed |
| Webhooks | 25 | Signature path never exercised with a real payload |
| Wallet | 68 | No double payout; phantom withdrawal rows (RT-P1-1) |
| Marketplace / Campaigns | 65 | Slot claim held; milestone leak |
| Contracts | 75 | Authz verified previously; untouched this pass |
| Chat | 78 | Membership enforced on read and write |
| Files | 45 | Signed-URL model sound; cross-tenant file matrix not re-run |
| Notifications | 40 | In-app works; push unverifiable |
| AI | 0 | Does not exist |
| CRM | 0 | Does not exist |
| Mobile | 40 | Money screens real; release build not inspected |
| Web | 15 | Marketing page only |
| Admin | 55 | Dispute path operational; no admin UI |
| Infrastructure | 28 | Backups tested; nothing deployed |
| Observability | 62 | Structured logs, request ids, metrics; client errors as 500s |
| Backups | 70 | Restore actually performed and verified |
| CI/CD | 65 | Lint, typecheck, unit and e2e in CI; no deploy stage |
| Performance | UNVERIFIED | No load environment |
| Scalability | 45 | Stateless API; in-memory socket presence; shared rate bucket |
| Privacy | 55 | Deletion, export, consent exist; legal review outstanding |
| Testing | 72 | 315 unit + 13 e2e; no load or failure-injection |
| **Overall** | **46** | One P0 confidentiality leak, one P1 money-record defect, payments unproven |

---

# Production Go / No-Go

# NO-GO

- **1 P0** — cross-tenant milestone leak (RT-P0-1), plus the carried
  single-disk repository risk.
- **3 P1** — phantom withdrawal rows; Cashfree unverified; nothing deployed.
- **Critical integration without evidence** — no payment has ever been executed
  against a real provider.

---

# Remediation queue

**P0**
1. Scope `milestones` in `campaigns.findById` the way `applications` and
   `escrows` already are. One-line class of fix; add an e2e assertion beside the
   existing outsider test so the three stay consistent.
2. Push to an off-machine private remote (`gh auth login`).

**P1**
3. Create the `Withdrawal` row only after the ledger debit succeeds, or mark it
   `FAILED` when `postIfSufficient` throws. Add a concurrency test asserting no
   `PENDING` row survives a refused payout.
4. Obtain Cashfree sandbox credentials and run §15 in full.
5. Deploy a staging environment with a public webhook URL and a secret store.

**P2**
6. Set `trust proxy` and key the throttler per user/IP.
7. Map `ProviderNotConfiguredError` to 503 and stop reporting it as a server fault.
8. Add per-account login lockout.

**P3**
9. Reject sub-paise payout amounts instead of rounding them up.

---

*No fixes were applied during this pass, no tests were weakened, and no
production behaviour was changed to make a test pass.*
