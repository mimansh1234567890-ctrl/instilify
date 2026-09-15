# Instilify — backend readiness audit

**Date:** 14 September 2026 · **Branch:** `org-roles-and-reliability` · **HEAD at audit:** `94e8dc0`
**Scale:** 43,022 LOC across 55 modules · 336 HTTP routes · 167 test files (117 unit specs, 50 end-to-end)

**Method.** Routes and guards were extracted mechanically from every `*.controller.ts`; authorization, concurrency and error-handling claims were read in source. Where something was not verified in this pass it says so rather than being asserted. Nothing below is carried from memory without a file and line behind it.

---

## 1. Executive verdict

**The engine is in better shape than the launch checklist is.** The correctness work is largely done; what remains is almost entirely outside the repository.

- **310 of 336 routes carry a guard.** The 26 that do not are auth endpoints, health probes, the Cashfree webhook, and four signed-link readers — each verified below, none of them an opening.
- **The money spine is complete and tested to the provider boundary**, with a double-entry ledger, 18 integrity checks, and a nightly sweep that now runs on a schedule rather than when somebody remembers.
- **Two stages of the payment pipeline have never executed**: the provider call and the payout call. Not because they are unwritten — because `CASHFREE_CLIENT_ID` is empty.
- **Three small defects were found in this pass**, all low severity, all fixed in the commit that follows this document. None of them is in the money arithmetic.

**Verdict: engineering-ready, not launch-ready, and the gap is four account signups rather than four sprints.**

---

## 2. Architecture

NestJS, Prisma/PostgreSQL, Redis, Socket.io. 55 feature modules. Money is confined to `wallet`, `payments`, `ledger`, `refunds`, `cancellations`, `disputes`, `tax`, `integrity` — the rest are clients of those.

`PAYMENT_PROVIDER` is an injection token (`payments.module.ts:21`) bound to `CashfreeProvider`. That indirection is what let Stripe be removed without touching business logic, and it is what lets the e2e suite substitute a signing mock without weakening the signature check.

---

## 3–4. Authentication and authorization

**Routes without a guard — all 26 accounted for:**

| Route | Why it is open | Verified |
|---|---|---|
| `POST /auth/*` (12 routes) | registration, login, Google, refresh, magic link, OTP, reset, 2FA | expected |
| `POST /webhooks/cashfree` | provider callback; authenticated by HMAC over the raw body | expected |
| `GET /health/live`, `/ready` | probes | expected |
| `GET /metrics` | constant-time `METRICS_TOKEN` compare when set (`metrics.controller.ts:31-39`) | ✅ |
| `GET /files/:key` | HMAC signature + expiry, **plus a path-traversal guard** (`files.controller.ts:38-48`) | ✅ |
| `GET /c/:handle`, `/campaigns/:id/agreement`, `/wallet/escrow/:id/receipt`, `/escrow/:id/checkout`, `/proof/:id`, `/verify/:code` | signed links; `signed-links.e2e-spec.ts` covers them | ✅ |
| `GET /t/:code` | click redirect | expected |
| `POST /t/:code/convert` | per-link `X-Tracking-Key`, checked at `tracking.service.ts:283` | ⚠️ see §21 |
| `GET /reconciliation` | deliberately public; returns a time, two booleans and rule names — no amounts, no ids, and reads the last sweep rather than running one | ✅ |

**Object-level authorization is server-side and is tested.** `idor-money.e2e-spec.ts` proves a stranger is refused every money route on a deal they are not party to, cannot release another brand's escrow "to anyone, including itself", cannot read a foreign escrow, and does not see it listed. `authorization.e2e-spec.ts`, `agreement-access`, `agency`, `organizations` and `hostile-auth` extend that to documents, representation and org boundaries.

A repeated and correct pattern: a non-party is told the object **does not exist** rather than that they may not touch it (`chat.service.ts:158-163`, and the same convention in contracts, disputes and uploads). A 403 confirms an id is real; a 404 does not.

**Chat, checked closely because WebSockets bypass HTTP guards.** `chat.gateway.ts` verifies the JWT on connect (`:57`), joins only the user's own conversation rooms (`:70-75`), and `sendMessage` authorises by letting `chatService.sendMessage` throw before it joins the named room (`:125-135`) — the comment there states exactly that. `typing` and `stopTyping` both call `isMember` (`:177`, `:194`).

---

## 5–7. Organizations, teams, agency

`organizations.e2e-spec.ts` and `agency.e2e-spec.ts` exist and pass, and the representation model (`Representation`, `RepresentationScope` = NEGOTIATE · ACCEPT_OFFERS · SUBMIT_WORK · VIEW_EARNINGS, each with PENDING/ACTIVE/REVOKED/EXPIRED) is enforced server-side rather than by UI hiding.

**Not fully audited in this pass.** Determining what is server-enforced versus UI-only across every agency route needs a route-by-route scope trace, which this pass did not do. Flagged as a **P1 audit gap**, not as a defect — no evidence of a hole was found, and none was looked for exhaustively.

---

## 8–13. Deal loop, messaging, notifications

Covered by `deal-loop`, `offers`, `proposals`, `milestone-transitions`, `deliverable-comments`, `content-route-order` e2e specs. Recent commits closed real gaps here rather than cosmetic ones: `f1fc3d5` ("the four remaining events that only spoke when things went well"), `987970c` ("the happy path announced itself and the reversal did not"), `1603dba` ("a refunded brand could not see the money come back"). The pattern being fixed — events fire on success and stay silent on reversal — is the right thing to have been hunting.

---

## 20–23. Money: stage by stage

Per the brief's classification. **Evidence column is what makes the label defensible.**

| Stage | Status | Evidence |
|---|---|---|
| Agreement | **IMPLEMENTED** | accepted `Offer` writes the single commercial number; contract total must equal it |
| Checkout | **IMPLEMENTED** | `checkout.controller.ts`, signed link; `checkout.e2e-spec.ts` |
| **Payment provider call** | **UNVERIFIED** | `CashfreeProvider` is the bound `PAYMENT_PROVIDER`; `CASHFREE_CLIENT_ID` is **empty**. The outbound HTTP call has never executed. |
| Webhook | **IMPLEMENTED** | the **real** `CashfreeProvider.verifyWebhook` runs in e2e against payloads the mock signs with the real scheme; only the outbound call is substituted |
| Escrow | **IMPLEMENTED** | `PENDING_PAYMENT → FUNDED` only on webhook confirmation; conditional claim at `wallet.service.ts:1161` |
| Ledger | **IMPLEMENTED** | double-entry, immutable, idempotency-keyed; 18 integrity checks |
| Approval | **IMPLEMENTED** | `milestone-transitions.e2e-spec.ts` |
| Release | **IMPLEMENTED** | per-milestone, fee withheld once at funding, last milestone sweeps the remainder |
| **Payout** | **UNVERIFIED** | `CashfreePayoutsService` written; same missing credentials |

**Do not describe this product as payment-ready.** Every internal step is proven; the two steps that leave the building are not, and cannot be until credentials and a public HTTPS webhook URL exist. `scripts/verify-cashfree.ts` **refuses to run** without credentials rather than simulating a pass (`:57`, `:63`) — that refusal is a feature and should not be "fixed".

---

## 15. Data integrity and concurrency

Verified patterns, all present:

- **Conditional claims** — `tx.escrow.updateMany` scoped to the prior state (`wallet.service.ts:1161`), so two concurrent releases cannot both win; same shape at `:1338` for milestones.
- **Balance-checked posting** — `ledger.postIfSufficient` (`wallet.service.ts:1599`) takes a row lock before reading the balance, which is what makes a double withdrawal impossible rather than unlikely.
- **Webhook idempotency** — unique `(provider, eventId)`, plus the ledger posting keyed on the same event id, so a race between two deliveries still posts once.
- **Money is BigInt paise throughout**; the rupee boundary is `common/money.ts` and nowhere else.

---

## 17. Observability

- **Structured logging, request IDs** — present (`id=…` on every HTTP log line).
- **Prometheus metrics** — present and token-guarded.
- **18 integrity checks on a nightly schedule** — `integrity-sweep` is a registered task (`task-registry.ts:81`), and the result is published at `GET /reconciliation`. This is the strongest single piece of production hygiene in the repository.
- **Sentry** — `SENTRY_DSN` is **required in production** by `env.validation.ts:242`, and is absent locally. Owner action, not a code gap.

**Where a production failure would still be invisible:** an unhandled promise rejection from a fire-and-forget call. The codebase was killed by exactly this once — `SchedulerWorker` called `void this.tick()`, a `P2028` pool timeout became an unhandled rejection, and Node terminated the whole API from a timer nobody was awaiting. Every such call site now carries a `.catch()` **except one**, in §21.

---

## 21. Findings, with fixes

Three, all low severity, all small, none in the money arithmetic. All fixed in the commit following this document.

### F1 — `markRead` emits into a conversation without checking membership
**Evidence:** `chat.gateway.ts:143-156`. `chatService.markRead` is safe on its own — `updateMany` scoped to `{ conversationId, userId }` updates zero rows for a non-member — but the gateway then emits `messagesRead` to `convo:<id>` **unconditionally**, including when nothing was updated.
**Risk:** a non-member can inject a false read-receipt into a conversation they are not in. Not disclosure — they never join the room, so nothing comes back. Spoofing only.
**Why it is a defect rather than a choice:** every other socket handler authorises. `typing` and `stopTyping` call `isMember`; `sendMessage` lets the service throw. `markRead` is the only one that does neither and still emits.
**Recommendation:** check `isMember` before emitting, exactly as `typing` does. **Priority: P2.**

### F2 — a conversion API key is compared with `!==`
**Evidence:** `tracking.service.ts:283` — `if (link.conversionApiKey !== params.apiKey)`.
**Risk:** timing-comparison leak on a secret. The endpoint creates commission accruals, so it is a money-bearing route.
**Why it is a defect rather than a choice:** this codebase has already decided this class matters, twice, with comments saying so — `metrics.controller.ts:37` ("Constant time: a plain === leaks the token a character at a time") and the receipt signature check. This one call site did not get the same treatment.
**Recommendation:** `timingSafeEqual`, with the length guard those two already use. **Priority: P2.**

### F3 — the one fire-and-forget call without a `.catch()`
**Evidence:** `wallet.service.ts:1411` — `void this.referralConversion.onDealCompleted(creatorUserId);`
**Current state:** safe today. `ReferralConversionService.onDealCompleted` wraps its whole body in try/catch and returns `{ converted: false }` on failure; that behaviour is pinned by two tests.
**Risk:** it is the only `void` in `src/` without a `.catch()`, and it sits on the release path. Its safety depends on a *different file* never throwing before its own try block. The API has already been killed once by precisely this shape.
**Recommendation:** add the `.catch()`. One line, defence in depth, consistent with `magic-link.service.ts:151` and `worker.service.ts:66,97`. **Priority: P3.**

---

## 33. Gaps by priority

| | Gap | Class |
|---|---|---|
| **P0** | Cashfree credentials — the provider and payout calls have never run | **OPERATIONS** (account signup) |
| **P0** | No deployment — no public HTTPS URL, so the webhook has never been delivered. This blocks the P0 above. | **OPERATIONS** |
| **P0** | EAS `projectId` absent — the app cannot be built for the stores at all | **OPERATIONS** |
| **P1** | `SENTRY_DSN` unset — production errors would go to logs only | **OPERATIONS** |
| **P1** | Agency/representation scope enforcement not exhaustively traced | **BACKEND AUDIT** |
| **P1** | s.194-O threshold: deals funded in parallel each price against a year-to-date of zero | **PRODUCT DECISION** (needs a CA; `IntegrityService.thresholdCrossings` reports the shortfall meanwhile) |
| **P2** | F1, F2 above | **BACKEND** — fixed |
| **P3** | F3 above | **BACKEND** — fixed |
| **P3** | `docs/legal/` grievance officer must be a named real person (IT Rules 2021) | **OPERATIONS / LEGAL** |

**Note the shape of this table.** Every P0 is an operations item. There is no P0 engineering gap.

---

## 34. Decisions needing a human

1. **The s.194-O threshold interpretation.** Once a creator's year crosses ₹5,00,000, is the earlier ₹5,00,000 also deductible, or only credits from the crossing deal onward? And should escrows still awaiting payment count toward the running total? Both are tax-interpretation questions. The code does not guess; it reports the difference as a `tds-under-threshold` warning.
2. **Who bears the platform fee.** Today the creator does — `creatorAmount` is the remainder — which contradicts any "free for creators" positioning.
3. **Published rates.** No rate is public, deliberately.

---

## 35. Top backend actions

Ranked by value per unit of risk. The list is short because the backlog genuinely is.

1. Obtain Cashfree sandbox credentials and run `scripts/verify-cashfree.ts`. **This is the single highest-value action available on this project.**
2. Deploy to a host with a public HTTPS URL so the webhook can be delivered — this unblocks (1).
3. Set `SENTRY_DSN`.
4. Trace agency representation scopes route by route and write the e2e cases that pin them (P1 audit gap, §5–7).
5. Get the threshold question answered and close `thresholdCrossings`.

Below that, the honest answer is that there is no urgent backend work. The remaining risk in this product is operational and legal, not architectural.
