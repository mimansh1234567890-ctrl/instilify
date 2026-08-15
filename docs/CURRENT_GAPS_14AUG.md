# Instilify — Current Gaps (A–Z)

**Date:** 14 August 2026  
**HEAD:** `6d03b2a` — *Give the deal its missing middle: a creator can deliver, a brand can accept*  
**Working tree:** clean  
**Remote:** local `backup` only — no GitHub `origin`

This supersedes `COMPLETE_FIX_BACKLOG.md` (10 Aug) and updates `PRODUCTION_GAP_REPORT.md` (11 Aug, commit `31b0b25`). Stripe is gone. Cashfree is the provider. The deal loop on the **server** is largely built and journey-tested; the **phone still cannot complete a payment**.

---

## One-line verdict

**Server deal loop: real. App pay step: missing. Deploy: missing. Cashfree: never called. Repo: one disk.**

A creator can discover → negotiate → contract → deliver → get paid **in code and e2e with a stubbed provider**. A brand on a phone **cannot actually pay**. Nothing is hosted. That is the product.

---

## What already works (do not re-open)

### Server
- Auth: register (no ADMIN), login lockout, hashed refresh + replay detection, JWT role from DB, OTP reset, consent at signup, account export/delete
- Campaigns: create, apply, accept/reject, ownership on most reads
- Offers: propose / counter / accept / reject / withdraw, one live offer, expiry
- Contracts: joined to agreed price, own-campaign check
- Milestones: assign, submit versions, approve, revision; release names one approved funded unpaid milestone
- Escrow: `PENDING_PAYMENT` → webhook `FUNDED`; fee once; `releasedAmount`; last milestone sweeps remainder
- Disputes: freeze escrow; staff resolve (ADMIN via DB grant, not HTTP); e2e proven
- Ledger: double-entry BigInt paise; concurrent release/payout held under attack
- Cashfree **adapter** (orders, webhook verify, payouts, beneficiaries) — **not live-tested**
- Storage interface; prod fail-closed without S3
- Env validation at boot (prod refuses missing Cashfree / JWT / S3 / SMTP / metrics)
- Health live/ready, metrics token, Sentry hook, helmet, throttle, 413 bodies
- Chat membership on HTTP read + WS write
- Reviews / reputation / rebook / financial centre / timeline APIs
- Saved-creators (CRM contact subset)
- E2E: deal loop, authorization, dispute resolution (provider stubbed)
- Backup/restore scripts; restore actually performed once
- FK indexes; list caps on main APIs; server ESLint in CI

### Mobile (wired)
- Campaign detail: load API, accept/reject, negotiate, fund button, milestone tab, release
- Negotiate / offers full state machine
- Milestone submit / approve / revision / upload
- Escrow list, file dispute
- Payout-account (bank/UPI → Cashfree beneficiary)
- Withdraw, wallet (online), financial-centre
- Contract **list / detail / accept / send** (create is fake)
- Chat: socket send + HTTP reads
- In-app notification fetch
- Creator score
- 10 unfinished features gated in `lib/features.ts` (AI, tax, leaderboard, …)

---

## P0 — Still blocking (cannot earn / can lose the product)

### P0-1 · Repo on one disk
Only remote is `~/Projects/instilify-backup.git` on the same machine as the scratch tree.  
**Fix:** `gh auth login` → private GitHub `origin` → push. Secret scan is clean.

### P0-2 · Brand never completes Cashfree checkout
After `api.fundEscrow`, `campaign-detail.tsx` toasts “complete the payment” and **never opens checkout**. No Cashfree SDK. Escrow stays `PENDING_PAYMENT`; release correctly refuses.  
**Fix:** Open Cashfree hosted checkout with `payment_session_id` (`clientSecret`); return URL; refresh until `FUNDED`.

### P0-3 · Cashfree never called (sandbox)
Adapter is written to docs. `scripts/verify-cashfree.ts` has **never been run**. No keys. No public webhook URL.  
**Fix:** Sandbox keys + staging HTTPS webhook; run the six steps in `docs/PAYMENTS.md`.

### P0-4 · `fundEscrow` missing `customerPhone`
Cashfree `createIntent` **requires** phone. Wallet fund metadata does not pass it → live checkout will throw even after P0-2.  
**Fix:** Pass brand phone (and email) into payment metadata from the user/brand profile.

### P0-5 · Any BRAND can fund another brand’s campaign
`fundEscrow` does not check `campaign.brandId === caller`. Release and addMilestone do.  
**Fix:** Load campaign; 403 unless owner.

### P0-6 · Leave-review screen unreachable
`leave-review.tsx` is API-wired. Nothing navigates to it. Reputation loop dead in UI.  
**Fix:** CTA on completed campaign detail.

---

## P1 — High (deal incomplete / ops / money leftovers)

| ID | Gap | Fix |
|----|-----|-----|
| P1-1 | No deploy / staging / secret store | Host API + PG + Redis; secrets; webhook URL |
| P1-2 | No EAS `projectId` | `eas init` + preview builds |
| P1-3 | Contract **create** is a fake wizard; list Create = `notReady` | Wire `api.createContract` |
| P1-4 | Chat send is socket-only (no HTTP POST messages) | `POST /chat/conversations/:id/messages` + client fallback |
| P1-5 | No push (`expo-notifications`); `updatePushToken` unused | Register token on login |
| P1-6 | Google buttons are toasts; no native SDK | Google Sign-In + `api.googleAuth` |
| P1-7 | Staff ADMIN only via DB; no seed staff / runbook in product | Document + seed or CLI |
| P1-8 | Webhook does not verify amount vs escrow row | Match escrow before ledger post |
| P1-9 | `payout.failed` webhook IGNORED (no reverse) | Reverse like transfer catch |
| P1-10 | Payout TX marked COMPLETED before webhook | Keep PENDING until `payout.paid` |
| P1-11 | Dispute award can skip `wallet.balance` cache → `_drift` | Sync cache or drop column |
| P1-12 | Dockerfile: no HEALTHCHECK, no `migrate deploy` | Release job |
| P1-13 | Off-machine DB backups (scripts exist, nothing scheduled) | Ship dumps to S3 + cron |
| P1-14 | Orphan mock routes still registered: `/milestones`, `/reviews`, `/proposals` | Hide or delete from nav |

---

## P2 — Medium (honesty, security extras, schema)

### Mobile honesty
- ~**133** `notReady(` across **56** screens (~97 route files)
- ~**27** screens import `lib/api` directly; rest mostly chrome
- Fake money still on: profile stats, withdraw method cards, revenue-analytics, deal-tracker, brand-detail, analytics charts, content-performance, campaign-analytics, saved, chat offline seed
- `socialAnalytics` is `false` in `features.ts` but analytics / revenue / platform-breakdown screens are **not gated**
- Invoice create / send `notReady`; `createInvoice` unused
- 14 unused `api.ts` methods (`createContract`, `resolveDispute`, `aiMatch`, file ops, …)

### Auth / compliance
- No email-verification API (`User.verified` only set on Google)
- TwoFactor / Passkey / MagicLink / Session models unused
- Consent recorded; not enforced on later logins if policy version bumps
- Privacy/Terms pages still marketing “coming soon”
- Chat WS JWT does not re-check `deletedAt` (HTTP does)

### Server leftovers
- Unbounded: chat conversation list, financial dumps, reputation, analytics month scan, GDPR export
- CRM = saved-creators only (no CrmDeal / CrmActivity)
- ~20 schema models with no API (org, subscriptions, badges, calendar, referrals, FeatureFlag, File table, …)
- `File` Prisma model unused (uploads go through storage)
- Sentry DSN empty (warn-only in prod, does not fail boot)

### Docs drift
- `docs/ENVIRONMENTS.md` still lists Stripe keys as required
- `COMPLETE_FIX_BACKLOG.md` still talks PaymentSheet / Stripe

---

## P3 — Later (explicitly not the product yet)

Agency / Organization · full CRM pipeline · portfolio / media kit · subscriptions · AI · tax engine · automations · passkeys · group chat · store submit (`PUBLISHED=false`) · Redis Socket.IO adapter (needed before 2 API replicas) · mobile ESLint in CI

---

## Infra HAVE vs NEED

| | HAVE | NEED |
|--|------|------|
| Git | Local `backup` | GitHub `origin` |
| Run locally | Compose PG 5433 / Redis 6380 / API 3001 + MinIO/Mailpit | — |
| CI | Lint/typecheck/test/e2e/build | CD deploy |
| Image | Dockerfile | HEALTHCHECK + migrate |
| Payments | Cashfree code | Keys + sandbox run + checkout UI |
| Storage | Fail-closed in prod | Real bucket |
| Backups | `backup.sh` / `restore.sh` verified once | Off-machine schedule |
| Mobile builds | `eas.json` profiles | `eas init` |
| Observability | Health, metrics, Sentry hook | Live DSN + scrape |

**Staging cost (unchanged):** roughly $30–70/mo before Apple/Play.

---

## Empty credentials (block live money)

```
CASHFREE_CLIENT_ID / CASHFREE_CLIENT_SECRET / CASHFREE_RETURN_URL
GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
SMTP_USER / SMTP_PASS
S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY
SENTRY_DSN / METRICS_TOKEN / APP_VERSION
EXPO_ACCESS_TOKEN
EXPO_PUBLIC_API_URL
```

---

## Scorecard (14 Aug, vs 10 Aug)

| Area | 10 Aug | Now | Note |
|------|------:|----:|------|
| Server deal loop | 6 | **8** | Offers, milestones, reviews, timeline shipped |
| Money correctness | 7 | **7.5** | Adapter real; never live; fund ownership + phone bugs |
| Mobile deal loop | 3 | **5** | Wired until checkout toast |
| Security | 6 | **7** | Authz/red-team fixes; MFA still absent |
| Infra / deploy | 2 | **3** | Scripts + env validation; still undeployed |
| App honesty | 3 | **4** | 10 screens gated; 56 still have notReady |
| Monetization ready | 2 | **2** | Still cannot collect |
| Launch ready | 2 | **2** | Same blockers: git, host, Cashfree |
| **Overall** | ~4.5 | **~5.5 / 10** | Foundation jumped; earn/deploy did not |

Red-team leftover verdict is still **NO-GO** until GitHub + Cashfree sandbox + deploy.

---

## Fix order (do this, ignore the rest)

1. GitHub private remote  
2. Pass `customerPhone` + campaign ownership on `fundEscrow`  
3. Cashfree checkout in the app after fund  
4. Staging + sandbox keys + webhook URL + `verify-cashfree.ts`  
5. Leave-review CTA; contract create  
6. Seed/document staff ADMIN  
7. Chat HTTP send; hide mock `/milestones` `/reviews` `/proposals`  
8. Gate leftover fake-analytics screens  
9. `eas init` + preview  
10. Then: backups off-machine, Privacy/Terms, email verify, Cashfree India live

**MVP “done when”:** stranger brand pays via Cashfree checkout → webhook FUNDED → creator delivers → brand accepts → release → beneficiary payout — on a **hosted** API, with the repo **off this disk**.
