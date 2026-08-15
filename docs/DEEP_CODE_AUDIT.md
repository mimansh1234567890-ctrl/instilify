# Instilify — Deep Code Audit

**Date:** 14 August 2026 (second pass, file-read)  
**HEAD:** `6d03b2a`  
**Method:** Direct reads of auth, wallet, Cashfree, chat, campaigns, offers, contracts, milestones, disputes, reviews, invoices, users, account, plus inventories of schema / `lib/api.ts` / routes / CI.

This goes deeper than `CURRENT_GAPS_14AUG.md`. That file is still right on P0 money/deploy. **This file adds auth/onboarding holes and deal-loop mismatches that only showed up by reading the screens.**

---

## Verdict

The **money state machine on the server is serious**. The **onboarding and pay UX are not**. A new brand can “finish” profile setup without anything landing on the server; a new creator can 400 on platforms; a brand can tap Fund Escrow and never pay; Cashfree will reject the order for missing phone even if checkout existed.

**Do not treat 90 screens as a product.** Treat: register → profile → campaign → offer → contract → **pay** → deliver → release → review.

---

## A. Money / Cashfree (confirmed in source)

| ID | Severity | Finding | Evidence |
|----|----------|---------|----------|
| M1 | P0 | Fund creates intent, app never opens checkout | `app/campaign-detail.tsx:167-175` |
| M2 | P0 | `createIntent` requires `customerPhone`; fund metadata omits it | `cashfree.provider.ts:143-147`, `wallet.service.ts:221-225` |
| M3 | P0 | `User` has **no phone field**; nowhere to load a brand phone for PG | `schema.prisma` User vs `CrmContact.phone` / payout DTO only |
| M4 | P0 | `fundEscrow` does not check `campaign.brandId === caller` | `wallet.controller.ts:88-91`, `wallet.service.ts:143-218` |
| M5 | P0 | `fundEscrow` does not require an application — arbitrary `creatorUserId` if `agreedAmount` is null | `wallet.service.ts:162-182` |
| M6 | P0 | Cashfree sandbox never executed | `scripts/verify-cashfree.ts`, empty env |
| M7 | P1 | `payout.failed` webhook IGNORED after reservation | `webhooks.service.ts:171-174` vs reverse only in `createTransfer` catch `:767-786` |
| M8 | P1 | `payment.succeeded` does not match amount to escrow row | `webhooks.service.ts:88-129` |
| M9 | P1 | Dispute award credits ledger, skips `wallet.balance` / `releasedAmount` | `disputes.service.ts:331-360` vs `wallet.service.ts:564-569` |
| M10 | P1 | Invoice `PAID` is a status flip — no ledger/escrow | `invoices.service.ts:117-142`; `invoice-detail.tsx` “Mark as paid” |
| M11 | P2 | Invoice create: no campaign / `toUserId` party check | `invoices.service.ts:58-113` |
| M12 | P2 | Financial “upcoming” uses gross milestone amount, not net-of-fee | `financial.service.ts:181-184` |

**Solid (do not re-open):** agreedAmount equality; PENDING_PAYMENT; fee once; release brand-only + milestone-named + remaining claim; payout reverse on **sync** transfer fail; payout.paid no longer double-debits; beneficiary id server-derived.

---

## B. Auth / onboarding (new this pass)

| ID | Severity | Finding | Evidence |
|----|----------|---------|----------|
| A1 | P1 | Brand setup collects company/industry/website then **never sends**; no `PUT /users/me/brand-profile` | `profile-setup.tsx:150-164`; users controller has creator update only |
| A2 | P1 | Creator platforms sent lowercase (`instagram`, `twitter/x`); server `@IsIn(ContentPlatform)` uppercase; Twitch not in enum | `profile-setup.tsx:159`, `users.controller.ts:35` |
| A3 | P1 | `completeProfileSetup()` sets local `PROFILE_KEY` even if API failed / brand never saved | `lib/auth.tsx:199-201` |
| A4 | P1 | Terms checkbox never checked in `handleRegister`; server still writes consent | `register.tsx:72-102`, `auth.service.ts:115-120` |
| A5 | P1 | Security + privacy screens `notReady` for delete/export; **APIs exist** | `security-settings.tsx`, `privacy-settings.tsx` vs `account.controller.ts` |
| A6 | P1 | `edit-profile.tsx` uses local `updateUser()` — no `api.updateMe` | `lib/auth.tsx:210-212` |
| A7 | P2 | Google path: no consent rows; always CREATOR + empty creatorProfile | `auth.service.ts:214-237` |
| A8 | P2 | Google UI stub (client ID + native SDK missing) | `login.tsx:141-151` |
| A9 | P2 | Email lookup is case-sensitive; lockout keys lowercased | `auth.service.ts:146-155` |
| A10 | P2 | Avatar in setup never uploaded | `profile-setup.tsx:108-118` |
| A11 | P2 | Biometric auto-enabled at end of setup | `profile-setup.tsx:166-172` |
| A12 | P2 | Security settings fake 2FA/sessions; toggle does not call `setBiometricEnabled` | `security-settings.tsx` |
| A13 | P2 | No logged-in change-password endpoint | only OTP reset |
| A14 | P2 | Name interpolated unescaped in HTML email | `email.service.ts:67,115` |
| A15 | P2 | `User.onboarded` never written; device-local flag only | schema vs `lib/auth.tsx` |
| A16 | P2 | `_layout` registers `otp`; **no `app/otp.tsx`** | `_layout.tsx:162` |
| A17 | P3 | AGENCY registerable on server; app types only CREATOR/BRAND | `registerable-roles.ts` vs `lib/auth.tsx` |

**Solid:** ADMIN self-reg blocked; JWT role from DB; refresh hash + replay revoke; OTP crypto + rate limits; login enumeration hardening; account delete money-safe; profile field allowlists.

---

## C. Deal loop (server vs app)

| Step | Server | App |
|------|--------|-----|
| Discover / apply | Solid | Wired |
| Accept application | Solid + acceptedCount | Wired on campaign-detail |
| Negotiate / offers | Solid | `negotiate.tsx` wired |
| Offer accept → application ACCEPTED | **OPEN** — writes `agreedAmount` only | Brand must accept app separately |
| Contract create | API exists | **Fake wizard + list `notReady`** |
| Contract send/accept | Solid | Wired |
| Fund + pay | Intent OK; ownership/phone OPEN | Toast only |
| Milestone submit/approve | Solid | `milestone.tsx` wired; **`/milestones` mock** |
| Release | Solid | Wired via `getReleasable` |
| Dispute file | Solid | Wired |
| Dispute staff resolve | Solid | **No UI** (`resolveDispute` unused) |
| Review | Solid (needs COMPLETED campaign) | `leave-review` wired, **no nav**; `/reviews` mock |
| Campaign COMPLETED | Manual / `assertSettled` | No auto-complete after last release |
| Rebook / saved creators | Solid | Wired |
| Timeline / financial | Solid | Wired |

---

## D. Chat / notifications / files

| ID | Finding |
|----|---------|
| C1 | HTTP: no POST messages. Socket-only send. |
| C2 | WS `markRead` / `typing` skip `assertMember` |
| C3 | Push: `updatePushToken` never called; no `expo-notifications` |
| C4 | File list/refresh/delete APIs unused (upload used on milestone) |

---

## E. Surface inventory

| Item | Count |
|------|------:|
| Prisma models | 52 |
| …with server usage | 29 |
| …schema-only | 23 |
| Stack routes | ~92 |
| FeatureGate (all off) | 10 screens |
| `socialAnalytics` flag | defined, **no screen wrapped** |
| `notReady(` | ~133 / 56 files |
| `lib/api.ts` methods | ~88 |
| …called from app/lib | ~68 |
| …unused | ~20 |
| E2E tests | 11 (3 files), provider stubbed |
| Git remotes | 1 local `backup` |

**Schema-only (do not build until core pays):** Organization, OrgMember, Session, Passkey, TwoFactor, MagicLink, PortfolioItem, ContractTemplate, CrmDeal, CrmActivity, Badge, UserBadge, Subscription, CampaignMetric, SavedReport, Referral*, CalendarEvent, AiJob, Automation, DataExport, FeatureFlag, SystemConfig.

**Mock/orphan screens still routable:** `contract-create`, `milestones`, `reviews`, `proposals`, `crm`, `contacts`, plus ungated fake analytics (`revenue-analytics`, `platform-breakdown`, `content-performance`).

---

## F. Infra (unchanged, still true)

- No GitHub `origin`
- No deploy / CD / EAS projectId
- CI: mobile typecheck+test; server lint+tsc+unit+e2e+build; web tsc+build. **No deploy.**
- Dockerfile: no HEALTHCHECK, no migrate
- Compose: local PG/Redis/MinIO/Mailpit — good for dev
- Prod env validation: Cashfree + S3 + SMTP + JWT + METRICS — keys empty
- Backups: scripts exist; not off-machine / not scheduled

---

## G. What to fix first (only this list)

1. GitHub private remote  
2. `fundEscrow`: own campaign + accepted creator + pass phone/email (add User.phone or collect at fund)  
3. Cashfree WebCheckout / WebBrowser with `payment_session_id`  
4. Staging + sandbox keys + `verify-cashfree.ts`  
5. Brand profile API + fix platform enums on setup  
6. Wire privacy delete/export; stop `notReady` on APIs that exist  
7. Contract create; leave-review CTA; hide mock `/milestones` `/reviews` `/proposals` `/crm`  
8. Offer accept → application ACCEPTED; campaign complete after last release  
9. `payout.failed` reverse; dispute wallet sync  
10. Chat HTTP POST messages  

Everything else (AI, tax, CRM deals, agency, MFA, subscriptions) is **not the product yet**.
