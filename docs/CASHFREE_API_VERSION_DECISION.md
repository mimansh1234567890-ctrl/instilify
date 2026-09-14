# Cashfree API version — decision

**Date:** 14 September 2026 · **HEAD:** `7eead7b` · **Scope:** decide only. Nothing was implemented; no code, config or version was changed.

**Sources:** Cashfree's own published documentation, fetched during this investigation. No blogs, no Stack Overflow, no memory. Where the documentation does not answer a question, this says so.

---

## 1. Current implementation

| | Value | Where |
|---|---|---|
| PG `x-api-version` | **`2023-08-01`** | `cashfree.provider.ts:198` (env `CASHFREE_API_VERSION`, already configurable) |
| Payouts `x-api-version` | `2024-01-01` | `:202` (env `CASHFREE_PAYOUT_API_VERSION`) |
| PG base | `sandbox.cashfree.com/pg` · `api.cashfree.com/pg` | `:172-174` |
| Payouts base | `sandbox.cashfree.com/payout` · `api.cashfree.com/payout` | `:191-193` |

### 1.1 Every endpoint Instilify actually calls — the whole list

| # | Method | Path | Request body | Response fields consumed |
|---|---|---|---|---|
| 1 | POST | `{pg}/orders` | `order_id`, `order_amount`, `order_currency`, `customer_details{customer_id, customer_phone, customer_email?}`, `order_meta{return_url?}`, `order_tags` | `cf_order_id`, `order_id`, `payment_session_id`, `order_status` |
| 2 | POST | `{pg}/orders/{order_id}/refunds` | `refund_id`, `refund_amount`, `refund_note` | `cf_refund_id`, `refund_id` |
| 3 | POST | `{payout}/transfers` | `transfer_id`, `transfer_amount`, `beneficiary_details{beneficiary_id}`, `transfer_remarks` | `transfer_id`, `cf_transfer_id`, `status` |
| 4 | POST | `{payout}/beneficiary` | `beneficiary_id`, `beneficiary_name`, instrument details | beneficiary id |

**That is all four.** Verified by grep, not assumption — and the absence is as important as the presence:

```
grep -c "settlement|subscription" src/payments/cashfree.provider.ts   → 1
```
…and that single match is a **comment** about the settlement *webhook*, at `:404`. **Instilify never calls the Settlements API and never calls the Subscriptions API.** That fact decides most of this document.

### 1.2 Webhook events consumed

`PAYMENT_SUCCESS_WEBHOOK` · `PAYMENT_FAILED_WEBHOOK` · `PAYMENT_USER_DROPPED_WEBHOOK` · `REFUND_STATUS_WEBHOOK` · `TRANSFER_SUCCESS` · `TRANSFER_FAILED` · `TRANSFER_REVERSED` · `TRANSFER_REJECTED` · `TRANSFER_ACKNOWLEDGED`

Payload fields read: `data.order.{order_id, order_amount, order_currency, order_tags}`, `data.payment.payment_amount`, `data.refund.{refund_amount, refund_id, cf_refund_id}`, and for payouts `data.{transfer_id, cf_transfer_id, status}` — flat, because Payouts v2 does not nest.

---

## 2. Documentation evidence

| Question | Answer | Source |
|---|---|---|
| Current PG version | **`2026-01-01`** | latest API reference overview |
| Status of `2023-08-01` | listed among *previous versions* (with `2025-01-01`, `2022-09-01`, `2022-01-01`, `2021-05-21`); "for any new integrations, the latest version is recommended" | overview |
| Is `2023-08-01` withdrawn? | **The documentation does not say.** It is still documented; no end-of-life date is published. Cashfree support would have to confirm for a new merchant account. | — |
| Base URLs | unchanged in `2026-01-01` | latest overview |

### 2.1 The two documented breaking changes in `2026-01-01`

1. **Settlements** — `Get Settlements by Order ID` previously returned a flat `SettlementEntity`; it now returns a nested `OrderSettlementEntity`. Code reading `cf_payment_id`, `service_charge` or `settlement_amount` from the response root breaks.
2. **Subscriptions** — request body restructured into four nested objects. A breaking change requiring updates before switching.

The documentation warns that existing code reading the old shapes "will fail silently or throw errors after upgrading".

**Neither touches Instilify.** It calls neither API (§1.1).

---

## 3. Endpoint-by-endpoint comparison

### 3.1 Create Order — **COMPATIBLE**

| | `2023-08-01` (in use) | `2026-01-01` (documented) | Compatible? |
|---|---|---|---|
| Required: `order_amount` | sent | required, min 1 | ✅ |
| Required: `order_currency` | sent | required (defaults INR) | ✅ |
| Required: `customer_details.customer_id` | sent | required, 3–50, **alphanumeric only** | ⚠️ **see §5** |
| Required: `customer_details.customer_phone` | sent, normalised to 10 digits | required, 10 digits | ✅ |
| Optional: `order_id`, `order_meta`, `order_tags` | sent | still optional | ✅ |
| Response `cf_order_id` | consumed | returned | ✅ |
| Response `order_id` | consumed (preferred) | returned | ✅ |
| Response `payment_session_id` | consumed | returned | ✅ |
| Response `order_status` | consumed | returned | ✅ |

The documentation states **no newly required fields** relative to earlier versions for this endpoint.

### 3.2 Create Refund — **COMPATIBLE**

Path `POST /orders/{order_id}/refunds` is unchanged. Required `refund_amount` and `refund_id` (3–40 chars) — both sent. Response carries `cf_refund_id` and `refund_id`, which is exactly what the code reads (`cf_refund_id ?? refund_id ?? refundId`).

### 3.3 Payouts — **NOT AFFECTED**

Payouts is a separate product on its own version axis (`CASHFREE_PAYOUT_API_VERSION`, `2024-01-01`). The PG version decision does not touch it. Its base URLs and the `POST /beneficiary` and `POST /transfers` endpoints were verified against the Payouts v2 documentation in the previous pass and are correct as written.

### 3.4 Webhooks — **NOT VERSIONED BY THIS HEADER**

`x-api-version` is a request header on outbound calls. Inbound webhooks carry their own `x-webhook-signature` / `x-webhook-timestamp` and a `type` field, and the signature scheme — HMAC-SHA256 over `timestamp + rawBody`, base64, over the raw body — was confirmed against the current documentation and matches the implementation exactly.

**Unverified:** whether the *event type names* or payload shapes differ under a 2026-era account. The documentation does not tie webhook payloads to `x-api-version`, and nothing suggests these nine event names have changed. Stated as unknown rather than assumed.

---

## 4. Risk classification

| Difference | Impact | Why |
|---|---|---|
| Settlements response nested | **NO IMPACT** | endpoint never called |
| Subscription body restructured | **NO IMPACT** | endpoint never called |
| Create Order shape | **NO IMPACT** | required fields identical; all four consumed response fields still returned |
| Create Refund shape | **NO IMPACT** | path, required fields and consumed response fields unchanged |
| Payouts | **NO IMPACT** | separate version axis |
| Webhook event names under a 2026 account | **LOW, unverified** | not tied to `x-api-version` in the docs; would surface on the first sandbox webhook |
| `2023-08-01` possibly not served to new accounts | **MEDIUM, unverified** | documented but not current; no EOL published |

**Nothing is BLOCKING on the version axis.** No line of Instilify's code depends on anything `2026-01-01` changed.

---

## 5. A blocking finding — and it is *not* a version problem

While tracing the contract, one incompatibility surfaced that would fail **on either version**.

**`customer_id` is sent as a raw UUID.**

```
customer_id: params.metadata.userId        // cashfree.provider.ts:311, :325
```

`userId` is a UUID — `fd6a70e6-0c7e-47e2-b304-f23b94629c14` — containing four hyphens.

The documentation for `customer_details.customer_id` says: **"A unique identifier for the customer. Use alphanumeric values only"**, 3–50 characters. It explicitly contrasts this with `order_id`, which *does* permit underscores and hyphens.

**What makes this a defect rather than a guess:** this repository already owns the sanitiser and already applies it three times —

| Identifier | Sanitised? |
|---|---|
| `order_id` | ✅ `providerRefFor(key, 45)` |
| `refund_id` | ✅ `providerRefFor(key, 40)` |
| `transfer_id` | ✅ `providerRefFor(key, 40)` |
| `beneficiary_id` | ✅ `.replace(/[^a-zA-Z0-9_.|]/g, '_')` — fixed previously, for this exact reason |
| **`customer_id`** | ❌ **passed raw** |

The same class was found and fixed twice before (`beneficiary_id` kept hyphens; `beneficiary_name` was unfiltered). `customer_id` did not get the same treatment, and it sits on **the first call of the money loop** — order creation. A sandbox session would fail at step one.

- **Classification:** HIGH · **blocking the first real call** · **version-independent**
- **Minimal fix (not applied, per §07):** strip non-alphanumerics before sending, e.g. `customerId.replace(/[^a-zA-Z0-9]/g, '')` — a UUID becomes a stable 32-character hex string, well inside 3–50, and stays deterministic so the same user is the same Cashfree customer.
- **Caveat worth stating:** the constraint is documented as prose, not as a published regex, and some providers accept more than they document. It should be **confirmed in sandbox before the fix is written**, not fixed blind — the fix is cheap either way, but writing it on a guess is how documentation-driven fixes accumulate.

---

## 6. Decision

**Upgrade the default to `2026-01-01`, and verify it in the first sandbox session.**

Reasoning, in order of weight:

1. **Nothing Instilify calls is affected.** Both documented breaking changes are in APIs this integration does not use. Create Order and Create Refund are compatible field for field, request and response.
2. **Migration cost is zero today and only rises.** There are no live orders, no production data and no running integration to protect. The version is already an environment variable, so the change is one line and revertible in one line.
3. **A new integration should not launch on a deprecated version.** `2023-08-01` is four versions back and explicitly not recommended for new integrations. Shipping on it means scheduling this same migration later, with real money in flight.
4. **The unknowns are cheap to resolve and resolve in the same session.** Whether `2023-08-01` is still served, and whether webhook event names differ, are both answered by the sandbox run that has to happen anyway.

**Why not the alternatives:**

- **KEEP** — optimises for a stability that does not exist yet. Nothing is running.
- **CONFIGURABLE** — already true (`CASHFREE_API_VERSION`), so as a decision it is a no-op. The question was never *can* it be configured; it was what the default should be.

**Sequencing matters, and this is the part to get right:** set `CASHFREE_API_VERSION=2026-01-01` *before* the first `verify-cashfree.ts` run, so the sandbox session tests the version that will ship rather than one that will not. If `2026-01-01` misbehaves, reverting to `2023-08-01` is an env change and the session continues — which is why upgrading first is the cheaper order, not the riskier one.

---

## 7. Exact changes required by this decision

**None are applied in this task.** For the session that executes it:

1. `CASHFREE_API_VERSION=2026-01-01` in the sandbox environment. **No code change** — `cashfree.provider.ts:198` already reads it.
2. Only if sandbox confirms it: change the default at `:198` from `'2023-08-01'` to `'2026-01-01'`, so an unconfigured deployment is on the current version.
3. Separately and independently of the version: the `customer_id` sanitisation in §5, **after** the sandbox confirms the constraint is enforced.
4. No change to endpoints, request payloads, response parsing, webhook code or payout code. None is required.

---

## 8. Sandbox verification plan

Folds into `docs/CASHFREE_SANDBOX_VERIFICATION.md`; only the version-specific steps are listed here.

1. Set `CASHFREE_API_VERSION=2026-01-01`. Run `scripts/verify-cashfree.ts`.
2. **Order creation is the gate.** If `customer_id` is rejected, §5 is confirmed — apply the sanitisation and re-run. Capture the exact error body either way; that is the evidence deciding whether the constraint is enforced or merely documented.
3. Confirm the response still carries `payment_session_id`, `cf_order_id`, `order_id`, `order_status`.
4. Confirm the amount reads as rupees on the dashboard — a ₹1,000 order must show ₹1,000, not ₹100,000.
5. Take one payment through. Confirm the webhook verifies and that its `type` is one of the nine names in `EVENT_MAP`; an unmapped type is the one webhook-level surprise a version change could plausibly cause.
6. Issue one refund. Confirm `cf_refund_id` / `refund_id` come back as expected.
7. If any step fails on `2026-01-01`, set `CASHFREE_API_VERSION=2023-08-01` and repeat — the difference between the two runs is then the real migration list, measured rather than predicted.

**Record the outcome in this file.** Until then, the version question is decided but not proven.

---

DECISION: UPGRADE
