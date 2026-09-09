# Production execution matrix

> **This file has been wrong before.** Two rows were found stale on 9 Sep 2026 —
> the checkout sheet was marked NOT BUILT while it was shipped and wired, and
> `lib/features.ts` had six of eight flags describing a codebase it had left
> behind. A matrix that reports something missing which exists is worse than no
> matrix: work gets planned around a gap that is not there. **Check a row
> against the code before trusting it.**

**HEAD:** `3514549` · 9 September 2026 *(was `5ec9835` · 20 August — a stale HEAD is
how the two wrong rows above survived)*

Status vocabulary, used strictly:

- **VERIFIED** — exercised against something real, with evidence
- **UNVERIFIED** — implemented, never exercised outside our own code
- **ENG-COMPLETE** — nothing left to build; blocked only on an account
- **DEPLOY-BLOCKED** — needs infrastructure that does not exist
- **NOT BUILT** — deliberately, with the reason stated

**UNVERIFIED never becomes VERIFIED without evidence.**

---

## Deal engine — the dependency chain

| Feature | State | Test | Blocker | Priority |
|---|---|---|---|---|
| Application lifecycle (PENDING→VIEWED→SHORTLISTED→NEGOTIATING→ACCEPTED/REJECTED/WITHDRAWN) | VERIFIED | unit + live | — | done |
| Structured negotiation (offer/counter/accept/reject/withdraw/expire) | VERIFIED | 40 unit + live | — | done |
| Accepted offer authoritative | VERIFIED | unit + live | — | done |
| Contract bound to agreed amount | VERIFIED | unit + live | — | done |
| **READY_TO_FUND validation** | **VERIFIED** | unit + live | — | **this session** |
| Escrow funds exactly the agreed amount | VERIFIED | unit + live | — | done |
| Milestones ≤ agreed amount, ≤ campaign budget | VERIFIED | unit + live | — | done |
| Deliverable versions, immutable, per-version verdict | VERIFIED | unit + live | — | done |
| Release names one approved funded unpaid milestone | VERIFIED | unit + live | — | done |
| Campaign completion gates | VERIFIED | unit + live | — | done |
| Mutual reviews, gated on paid deal | VERIFIED | 25 unit + live | — | done |
| Creator score from settled outcomes | VERIFIED | 46 unit + live | — | done |
| Rebooking | VERIFIED | 16 unit + live | — | done |
| Saved creators (light CRM) | VERIFIED | unit + live | — | done |

## Money

| Feature | State | Test | Blocker | Priority |
|---|---|---|---|---|
| Double-entry ledger, integer paise | VERIFIED | unit + attack | — | done |
| Concurrency (release, payout) | VERIFIED | red team | — | done |
| Webhook idempotency + amount check | VERIFIED | 34 unit | — | done |
| `payout.failed` reverses the reservation | VERIFIED | unit | — | done |
| Financial centre (read model, no second ledger) | VERIFIED | live | — | done |
| Shareable receipt | VERIFIED | 20 live | — | done |
| **Cashfree order/webhook/payout** | **UNVERIFIED** | script ready, refuses to fake | **credentials** | **P0** |
| Checkout sheet | ENG-COMPLETE | unit | **credentials** | P0 |
| ↳ *corrected 9 Sep 2026* | — | `CheckoutService` + `CheckoutPageController` serve a signed page running Cashfree's own SDK; `campaign-detail.tsx` opens it via `getCheckoutLink`. The SDK decision was made — one page for web, iOS and Android — and this row still said NOT BUILT. | — | — |
| Post-checkout pending→funded | VERIFIED | 5 live | — | done |

## Account security

Added after this matrix was first written. Everything here is exercised by
automated tests on every push, and three of the guards are mutation-tested —
the enforcement was removed and the suite failed, which is what distinguishes a
test that proves a protection from one that exercises a happy path.

| Feature | State | Test | Blocker | Priority |
|---|---|---|---|---|
| TOTP enrolment, verification, replay protection | VERIFIED | 20 unit + 14 e2e | — | done |
| Recovery codes, hashed and single-use | VERIFIED | e2e, concurrent double-spend | — | done |
| Pending-auth (no session before second factor) | VERIFIED | e2e, replay rejected | — | done |
| Google OAuth cannot bypass 2FA | VERIFIED | e2e + mutation-tested | — | done |
| Sessions, listing and revocation | VERIFIED | 16 e2e | — | done |
| Deliberate revocation ≠ stolen-token replay | VERIFIED | e2e, revokedReason | — | done |
| Step-up, action-bound and single-use | VERIFIED | 17 e2e + mutation-tested | — | done |
| Payout-account change requires step-up | VERIFIED | e2e + mutation-tested | — | done |
| Recovery-code regeneration behind step-up | VERIFIED | 14 e2e + mutation-tested | — | done |
| Two-factor secrets encrypted at rest | VERIFIED | 11 unit, fails closed | — | done |
| Security UX (setup, disable, sessions, prompts) | VERIFIED | mobile suite | — | done |
| Passkeys | ENG-COMPLETE, **round trip UNVERIFIED** | 16 unit (policy only) | **verified domain + AASA + assetlinks + signing** | deferred |
| ↳ *built 9 Sep 2026* | — | `src/auth/passkey.service.ts` on `@simplewebauthn/server`. The clone-counter check, single-use challenges and the user-verification rule are tested. **No ceremony has ever completed against a real authenticator**, because `rpID` needs a registered domain. | — | — |

## Infrastructure

| Item | State | Evidence | Blocker | Priority |
|---|---|---|---|---|
| CI — API, mobile, web | VERIFIED | green on every push | — | done |
| P0 gate | VERIFIED | 10/10 runs, 104/104 each | — | done |
| Boot-time env validation | VERIFIED | 47 unit; refuses to start on a gap | — | done |
| Deploy preflight (shape, pre-migration) | VERIFIED | 9 unit; connects to nothing | — | done |
| Backup + restore tooling | VERIFIED | dev restore, row counts + ledger sum 0 | — | done |
| Restore verification endpoints | VERIFIED | 6 e2e; catches mismatched key | — | done |
| Supabase client configuration | VERIFIED | 13 unit, pooled and direct | — | done |
| Container image | ENG-COMPLETE | `server/Dockerfile`, non-root, healthcheck | **no host chosen** | P0 |
| **Supabase project** | **DEPLOY-BLOCKED** | none created | **account** | **P0** |
| **Point-in-time recovery** | **DEPLOY-BLOCKED** | paid plan; not enabled | **Supabase plan** | **P0** |
| **Production restore rehearsal** | **UNVERIFIED** | only the dev database has been restored | **Supabase project** | **P0** |
| **Scheduled backups** | **DEPLOY-BLOCKED** | scripts ready, nothing runs them | **deployed environment** | **P0** |
| **Off-machine dump storage** | **DEPLOY-BLOCKED** | dumps write locally | **deployed environment** | P1 |
| **Mobile signing** | **DEPLOY-BLOCKED** | prebuild works; no credentials | **Apple + Google accounts** | **P0** |
| Marketing website | VERIFIED | 13 routes build; claims audited | — | done |

## Platform

| Feature | State | Test | Blocker | Priority |
|---|---|---|---|---|
| Auth, sessions, rotation, lockout | VERIFIED | 46 unit + red team | — | done |
| Object authorization / IDOR | VERIFIED | red team | — | done |
| Object storage (S3 path) | VERIFIED locally | 9 infra | prod bucket | P1 |
| Email (SMTP path) | VERIFIED locally | 9 email | prod relay | P1 |
| Deal emails on 8 events | VERIFIED | 9 live | — | done |
| Chat (socket + HTTP fallback) | VERIFIED | unit + live | — | done |
| Discovery filters, server-side | VERIFIED | 7 live | — | done |
| Public creator card | VERIFIED | 26 live | — | done |
| Brief templates | VERIFIED | live | — | done |
| Staff operations (CLI) | ENG-COMPLETE | — | — | done |
| Backup / restore | VERIFIED once | manual | off-site schedule | P1 |
| **Push notifications** | **NOT BUILT** | — | **device + token** | P2 |
| **Google sign-in** | **UNVERIFIED** | server side exists | **credentials** | P2 |
| **Sentry** | **UNVERIFIED** | reporter written | **DSN** | P1 |
| **Deployment / CI-CD** | **DEPLOY-BLOCKED** | CI runs locally | **host + GitHub** | **P0** |
| **EAS build** | **DEPLOY-BLOCKED** | — | **`eas init`** | P1 |

## Deliberately not built — and what has since been built anyway

Per §85's dependency rule — the deal system reaches funding and stops there, so
nothing may be layered on an unproven payment path.

**Nine models were listed here as unbuilt. On 9 Sep 2026 all nine were built.**
The reasoning below is kept rather than deleted, because most of it was right
and most of it was *honoured* rather than overridden — the constraint each row
named is still respected in what shipped.

| Domain | Models | The reason it was not built | Where it stands now |
|---|---|---|---|
| Organizations / agency | Organization, OrgMember | Gate 4. Tenant isolation is a large security surface; adding it before money works multiplies what must be re-attacked. | Built earlier. Note that `agency-grants-nothing.spec.ts` still enforces that AGENCY grants no route — an agency reaches brand-side things through `Representation`, never a role. |
| Subscriptions / billing | Subscription | Needs a second payment context. Cannot be designed sensibly before the first one has ever run. | **Reason honoured.** Plans, seats, trials and the status lifecycle are built and enforced; **no provider call exists and every paid price is `null`.** A tier is granted, not charged. The second payment context is still not built, exactly as this row says. |
| CRM beyond saved creators | CrmDeal, CrmActivity | Saved creators is the part the marketplace actually needs. The rest is a CRM product. | Still true. `Automation` can tag a contact and move its stage; it does not add a CRM. |
| Admin console | — | Real need, but disputes are operable today via CLI with an audited reason. A web console is a large authenticated surface over money. | Unchanged. `SystemConfig` adds settings behind the existing `StaffGuard`, with every change audited. |
| Analytics | CampaignMetric, SavedReport | §28: only on real data. There is none. | **Reason honoured.** The roll-up reads only measured outcomes, link clicks, conversions and actual escrow releases. `reach` is left at **zero** because nothing collected measures unique people — the previous snapshot reported follower counts as reach, which is a claim, not a measurement. |
| AI | AiJob, Automation | §85 forbids it before the deal system is complete. | `Automation` is a rules engine, not AI, and its action registry **cannot move money, accept an offer, change a permission or email an arbitrary address**. Approval stays a human act. |
| Auth extras | Passkey, TwoFactor, MagicLink, Session | Password + OTP + lockout + rotation is adequate. These are additive. | Built. Both new sign-in paths go through the **same** two-factor gate as password login — magic link unconditionally, passkey unless the device itself verified the user. Passkey's round trip is **unverified**: it needs a registered domain. |

## Fake features

23 screens gated behind `lib/features.ts`, each stating why. Security screen
rewritten to remove an invented security score, three fabricated devices and a
2FA toggle that defaulted to on.

**52 screens still contain a `notReady` control** (124 controls). 39 screens
are gated; 13 remain reachable, carrying 23 controls. See FINAL_AUDIT.md for
the list. Not reported as improved beyond what was counted.

## Web

3 screens. Marketing only. Gate 4 — a desktop workspace is a second full
client, and building it before the mobile deal loop is proven on a device
doubles the unverified surface.
