# Instilify — Complete Fix Backlog

**Date:** 10 August 2026  
**Verified against:** HEAD `2e0f290` (superseded)  
> **Stale — read `PRODUCTION_GAP_REPORT.md` instead.** This was written mid-remediation.
> The account module it lists as uncommitted has shipped, and many P2 items here
> are now closed. Kept for the per-screen mobile inventory, which is still accurate.  
**How this was built:** Parallel code scans (mobile, server, infra) cross-checked against live files and `docs/PRODUCTION_GAP_REPORT.md`.  
**Purpose:** Single document to fix everything later — prioritized, with IDs, evidence, and actions. Do not re-open items marked DONE.

---

## Executive summary

| Question | Answer |
|----------|--------|
| Does the **server money loop** work? | Largely **yes** (fund → webhook effect → release → Connect payout), verified with ledger math. Provider credentials never exercised live. |
| Can a **phone collect real payment**? | **No** — no PaymentSheet / Stripe RN SDK. |
| Production readiness | **~34/100** (ops missing). Engineering foundation stronger than that score suggests. |
| Biggest existential risk | Repo only on **one disk** (scratch + same-disk `backup` remote). |
| Single largest product blocker | **Mobile PaymentSheet** + Stripe test keys + public webhook URL. |

**Rough surface:** ~86 app screens · ~133 `notReady(` calls · ~56 stub screens · ~15 screens wired to API.

---

## Legend

| Severity | Meaning |
|----------|---------|
| **P0** | Do first — data loss, cannot earn, or money deadlock |
| **P1** | Blocks real deals / staging / ops |
| **P2** | Incomplete product / security / compliance |
| **P3** | Polish, schema cleanup, later features |

| Status | Meaning |
|--------|---------|
| **OPEN** | Still true — must fix |
| **WIP** | Code exists uncommitted — land it |
| **DONE** | Fixed since earlier audits — do not re-open |

---

## DONE — do not re-open

These were open in older audits and are **fixed on HEAD** (or verified in PRODUCTION_GAP_REPORT follow-ups):

- Escrow `PENDING_PAYMENT` → webhook `FUNDED`; fee once; `releasedAmount`; payout transfer reverse
- Connect routes: `GET payout/status`, `POST payout/onboarding`, `POST payout`
- Object authz (chat membership, campaign/analytics ownership)
- RegisterDto blocks ADMIN; JWT role from DB; refresh tokens hashed
- StorageModule (local + S3) wired; signed URLs
- Contracts + disputes APIs + state machines
- Chat socket wired from mobile (`lib/chat.tsx`)
- Campaign-detail real fund/release/accept (not milestone-id mock)
- Contract **detail** loads real API (not invented Nike legal) — create still open
- Party-facing disputes list + invoice detail units (`fromMinor`)
- Payload too large → **413** (was 500)
- FK indexes migration; list query caps/cursor on main list APIs
- Metrics gated by `METRICS_TOKEN` (prod fail-closed)
- Server ESLint + CI
- Health live/ready, request IDs, helmet, throttling, Swagger off in prod
- Double-entry ledger + BigInt minor units

---

## P0 — Critical

### P0-1 · Off-machine git remote (SPOF)
- **Status:** OPEN  
- **Evidence:** Only remote `backup` → `~/Projects/instilify-backup.git` (same machine/disk as scratch tree).  
- **Fix:** `gh auth login` → private GitHub `origin` → push. Keep local bare mirror as secondary.  
- **Blocked on:** Interactive GitHub login.  
- **Why:** Disk failure / scratch cleanup loses the product.

### P0-2 · Free disk / leave scratch if needed
- **Status:** OPEN (ops)  
- **Fix:** Free space; prefer clone outside IDE scratch for long-term work.

### P0-3 · Land account compliance WIP
- **Status:** WIP  
- **Evidence:** Untracked `server/src/account/*`, migration `20260810211500_add_consent_records`, edits to `app.module.ts` / `auth.service.ts`.  
- **Fix:** Finish tests → migrate → commit → push. Until then, consent/export/delete are not real on any other machine.

### P0-4 · Mobile PaymentSheet (cannot collect money)
- **ID:** DL-01 / DL-02  
- **Status:** OPEN  
- **Evidence:** `app/campaign-detail.tsx` gets `clientSecret`, toasts “complete the payment”; no `@stripe/stripe-react-native` in `package.json`. Escrow stays `PENDING_PAYMENT`; release correctly refuses.  
- **Fix:**
  1. Add Stripe RN + publishable key (`EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`).
  2. After `fundEscrow`, present PaymentSheet with `clientSecret`.
  3. Refresh escrows until `FUNDED` (webhook).
  4. Stripe test keys + public webhook URL on staging (P1).

### P0-5 · Admin / staff dispute resolve (money deadlock)
- **ID:** ADM-01 / DL-05  
- **Status:** OPEN  
- **Evidence:** `POST /disputes/:id/resolve` is staff-only; seed has **no ADMIN**; mobile never calls `api.resolveDispute`. Filing freezes escrow forever.  
- **Fix:** Seed staff user + minimal admin UI (or CLI runbook) that calls resolve with paise awards.

### P0-6 · Chat HTTP send fallback
- **ID:** CH-01 / CHAT-01  
- **Status:** OPEN  
- **Evidence:** `lib/chat.tsx` — if socket down, toast only. `ChatController` has no `POST …/messages` (WS-only write).  
- **Fix:** `POST /chat/conversations/:id/messages` + `api.sendMessageHttp` fallback; assert membership.

---

## P1 — High (deal loop + staging)

### Payments / money correctness leftovers

| ID | Status | Problem | Fix |
|----|--------|---------|-----|
| **PAY-01** | OPEN | `charge.refunded` uses cumulative `amount_refunded` → double-post risk on partial refunds | Prefer refund objects / delta accounting |
| **PAY-02** | OPEN | Webhook can post ledger without verifying amount vs escrow row | Match `escrowId` + amount before posting |
| **PAY-03** | OPEN | `fundEscrow` may not verify caller owns `campaignId` | Load campaign; 403 unless brand owner |
| **PAY-04** | OPEN | `payout.failed` webhook IGNORED after ledger already debited | Reverse reservation like transfer catch |
| **PAY-05** | OPEN | Payout TX marked COMPLETED before webhook settle | Keep PENDING until `payout.paid` |
| **PAY-08** | OPEN | Stripe keys never exercised live | Test keys + ngrok/staging webhook |
| **WAL-01** | OPEN | Dispute award credits ledger but may skip `wallet.balance` cache → `_drift` | Sync cache or drop column |
| **CF-01** | OPEN | Cashfree = zero code; India rails claim false | Adapter + webhook when India live |

### Mobile deal loop

| ID | Status | Problem | Fix |
|----|--------|---------|-----|
| **DL-03** | OPEN | `contract-create.tsx` fake wizard; `createContract` unused | Wire form → `toMinor` → API → detail |
| **DL-04** | OPEN | Contracts list Create → `notReady` | Route to real create |
| **DL-05** | OPEN | No staff resolve UI | See P0-5 |
| **DL-06** | OPEN | Fund defaults to full `budgetTotal` if no rate | Require explicit amount |
| **MN-01** | OPEN | Invoice create rates as rupees; `createInvoice` unused | Wire with `toMinor` |
| **FK-02..05** | OPEN | Fake payouts / payment-methods / tax / invoice mocks | Wire or DEMO/hide |

### Auth / product

| ID | Status | Problem | Fix |
|----|--------|---------|-----|
| **AU-01** | OPEN | Google UI stub; no native SDK | Google Sign-In + `googleAuth(idToken)` |
| **PN-01** | OPEN | No `expo-notifications`; `updatePushToken` unused | Register token on login |
| **API-01** | OPEN | Unused: createContract, createInvoice, resolveDispute, uploadFile, updatePushToken | Wire highest-value first |
| **NR-01** | OPEN | Delete Account `notReady` while `/account` WIP exists | Client methods for consent/export/delete |

### Infrastructure

| ID | Status | Problem | Fix |
|----|--------|---------|-----|
| **INF-01** | OPEN | No cloud deploy / CD / secrets manager | Staging host + Doppler/platform secrets |
| **INF-02** | OPEN | No DB backups / restore drill | Managed Postgres backups + test restore |
| **INF-03** | OPEN | No e2e against real Postgres | Deal-loop e2e in CI (route table already bitten once) |
| **INF-04** | OPEN | S3 keys missing; prod can fall back to disk | Private bucket; fail-closed in production |
| **INF-05** | OPEN | SMTP empty; OTP email dead in real use | Resend/SES + SPF/DKIM |
| **INF-06** | OPEN | No `eas.projectId` | `eas init` + preview builds |
| **INF-07** | OPEN | Dockerfile no migrate / HEALTHCHECK / non-root | Release job: migrate → roll |

**Empty secrets checklist**

```
STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET / EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY
GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
SMTP_USER / SMTP_PASS
S3_BUCKET / S3_REGION / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY [/ S3_ENDPOINT]
SENTRY_DSN / APP_VERSION / METRICS_TOKEN
EXPO_ACCESS_TOKEN
EXPO_PUBLIC_API_URL
OPENAI_API_KEY   # optional until AI ships
```

**Staging cost ballpark:** ~$30–70/mo (API + PG + Redis + object storage + email + Sentry).

---

## P2 — Medium

### Mobile

| ID | Problem | Fix |
|----|---------|-----|
| **CH-02..05** | Optimistic chat fail sticky; unread while open; typing/read unused; reconnect hygiene | Fix provider event handling |
| **AU-04..07** | Security settings fake sessions/2FA; biometric copy drift; change password notReady | Wire biometric gate; hide fake MFA |
| **DL-07..10** | Partial release UI; contract terminate; proposals/milestones mock | Wire or remove from nav |
| **NR-02..04** | ~70 shell screens (CRM, AI, media kit, bio-link, …) | Hide from prod nav; DEMO badge or delete |
| **FK-01, FK-06..08** | Offline seed money / CRM / withdraw method cards | Empty states when authenticated offline |
| **API-02..03** | Remaining unused api methods | Wire with screens or delete |

### Server

| ID | Problem | Fix |
|----|---------|-----|
| **AUTH-01** | No email verification | Verify link/OTP; gate sensitive actions |
| **AUTH-02** | TwoFactor/Passkey/MagicLink schema unused | Build or drop models |
| **AUTH-03** | Session model unused; no device revoke list | Device session API or drop |
| **AUTH-04** | Chat WS JWT skips `deletedAt` check | Same as HTTP strategy |
| **AUTH-05** | Google signup forces CREATOR + no consent | Role + consent on OAuth |
| **ACC-02..07** | Consent version drift; not enforced; export incomplete; brand PII on delete | Harden account module |
| **PAGE-01..03** | Chat conversations unbounded; some limits unclamped; export dumps | Cap / cursor / async export |
| **CHAT-02..03** | markRead/typing without membership; in-memory presence | assertMember; Redis presence |
| **SEC-01** | Auth routes under weak global 120/min only | Stricter login/forgot limits |
| **SCH-01..02** | Many schema models with no API; dormant `orgId` | Build deliberately or remove |
| **ADM-02** | ADMIN god-mode with no admin surface | Admin routes + audit |

### Ops / compliance

| ID | Problem | Fix |
|----|---------|-----|
| **P2-legal** | Privacy/Terms/Refund = “coming soon”; support claims compliance today | Publish docs; wire consent versions; legal review |
| **P2-sentry** | Sentry/metrics code ready, DSN empty | Enable on staging |
| **P2-mobile-lint** | Mobile has no ESLint in CI | Add lint job |
| **P2-socket-scale** | In-memory socket presence | Redis Socket.IO adapter before 2 replicas |
| **P2-deps** | npm audit noise (Expo build tree) | Careful non-breaking fixes; no blanket upgrade |

---

## P3 — Later / product expansion

Features with **screens or schema but no (or stub) backend** — treat as new builds, not bugfixes:

CRM · calendar · media kit · bio-link · tax centre · referrals · subscription billing · badges · portfolio · automations · AI assistant/captions/insights · team/agency OS · passkeys · leaderboards · content scheduler · hashtag/competitor tools · group chat

Also:

- Cashfree if India UPI-first (after Stripe test path works)
- Drop dual `wallet.balance` when `_drift` always 0
- `forbidNonWhitelisted` consistency for `__proto__`
- README / audit doc drift cleanup
- Store submit (`PUBLISHED=true`, real store IDs)

---

## Recommended fix order (use this sequence)

```
Week 0 (survival)
  1. P0-1 GitHub private origin + push
  2. P0-2 Disk / leave scratch if needed
  3. P0-3 Commit account WIP + migrate

Week 1 (money can move)
  4. Staging API + PG + Redis + secrets
  5. S3 + SMTP + Sentry DSN
  6. Stripe test keys + webhook URL
  7. P0-4 PaymentSheet end-to-end
  8. P0-5 Seed ADMIN + dispute resolve path
  9. Fix PAY-01..04 / WAL-01 if still open

Week 2 (deal product)
 10. DL-03/04 Contract create
 11. P0-6 Chat HTTP send
 12. PN-01 Push token registration
 13. eas init + preview build → staging API
 14. P1 e2e deal-loop against real Postgres

Week 3+ (ops + honesty)
 15. DB backup + restore drill
 16. Hide/DEMO shell screens; kill fake money UIs
 17. Privacy/Terms + enforce consent
 18. Email verify; Google Sign-In
 19. Cashfree only if launching India rails
 20. CD pipeline; then store submission
```

---

## Scorecard (current)

| Area | Score | Note |
|------|------:|------|
| Architecture | 68 | Ledger + provider interface sound |
| Backend core | 66 | Correct where built |
| Money / ledger | 75–82 | Logic strong; provider + mobile pay open |
| Mobile deal loop | 35–40 | Socket/chat/campaign improved; PaymentSheet missing |
| Security | 65–71 | Authz closed; MFA/verify/admin open |
| Infrastructure | 12–20 | Local only |
| Compliance | 15–25 | Account WIP helps; no published policies |
| Testing | 38 | Units only; e2e missing |
| UX completeness | 35 | Core journeys partial; most UI scaffolding |
| **Overall** | **~34–45** | Foundation real; not operable/sellable yet |

---

## Agents / sources

- Mobile scan (deal/chat/notReady/units/auth/push)
- Server scan (payments/auth/account/schema/admin/chat/pagination)
- Infra scan (git/deploy/secrets/EAS/compliance + PRODUCTION_GAP_REPORT reconciliation)
- Prior verified HEAD checks (`2e0f290`)

When fixing, prefer: **commit WIP → PaymentSheet → staging keys → admin resolve → e2e → hide mocks**.

---

## Quick “done when” definition for MVP sellable loop

A stranger brand and creator can, on a **staging** build:

1. Register / login  
2. Create campaign → apply → accept  
3. Create + accept contract  
4. **Fund escrow and complete PaymentSheet** → webhook FUNDED  
5. Chat (socket or HTTP)  
6. Release escrow → creator Connect onboarding → withdraw  
7. File dispute → **staff resolves** without stranded funds  
8. Export/delete account works  
9. Code lives on **GitHub**; DB has **tested backup**

Until those nine are true, do not claim production-ready.
