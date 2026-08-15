# Payments

## Why Cashfree, and why not Stripe

Stripe was removed entirely — not because credentials were missing, but because
**it could never have closed this loop.** Stripe does not support marketplace
payouts from an Indian platform to Indian creators. The "money in" half would
have worked; the "money out" half was unreachable no matter what keys were
supplied. Every week spent waiting on Stripe test keys was waiting for
something that would not have worked.

Cashfree does both halves — Payment Gateway to collect from brands, Payouts to
pay creators — which is what the product needs.

## Architecture

```
campaign / wallet / dispute / ledger code
              ↓
        PaymentProvider          ← the only thing business logic knows
              ↓
       CashfreeProvider
```

Nothing outside `src/payments` and `src/wallet/cashfree-payouts.service.ts`
names a provider. That is what let Stripe be removed and Cashfree put in its
place with **no change to campaign, wallet, dispute or ledger logic** — the 282
unit tests and the e2e suites covering the money loop passed throughout.

The ledger remains the accounting source of truth. The provider is told what
happened; it is never asked what the balance is.

## Units — the sharpest edge

| | Unit |
|---|---|
| Ledger, database, API responses | **paise**, `BigInt` |
| Cashfree API | **rupees**, decimal |

Stripe took minor units, so the old adapter passed amounts through untouched.
Cashfree does not. The conversion lives in `cashfree.provider.ts` and nowhere
else, done with integer arithmetic and a string — never `Number(paise) / 100`.
`paiseToRupeeString` and `rupeesToPaise` are pinned by tests including the
values a float would silently round.

## Configuration

```
CASHFREE_CLIENT_ID=""
CASHFREE_CLIENT_SECRET=""
CASHFREE_ENV="sandbox"          # sandbox unless explicitly "production"
CASHFREE_API_VERSION="2023-08-01"
CASHFREE_PAYOUT_API_VERSION="2024-01-01"
CASHFREE_RETURN_URL=""
```

`CASHFREE_ENV` defaults to sandbox, so a half-configured server cannot move
real money. Production boot fails without the client id and secret
(`env.validation.ts`).

## Payouts: beneficiaries, not Connect

Stripe Connect redirected the creator to a hosted page. Cashfree has no such
page. The app collects a bank account (number + IFSC) or a UPI id, registers a
**beneficiary**, and payouts are addressed to the beneficiary id that comes
back.

- The beneficiary id is derived from the user id **server-side**. A
  client-supplied id would let one creator point another's payouts at
  themselves.
- Bank details are passed straight to Cashfree. Only the beneficiary id is
  stored, so this system never becomes a store of account numbers.
- Screen: `app/payout-account.tsx`. Endpoint: `POST /wallet/payout/account`.

## Webhooks

`POST /api/webhooks/cashfree`, outside the auth guard — the caller is Cashfree,
not a user, and **the signature over the raw body is the authentication.**

Cashfree signs `timestamp + rawBody` with the client secret (base64 HMAC-SHA256),
sent as `x-webhook-signature` with `x-webhook-timestamp`. Because the timestamp
is inside the signed payload, an old body cannot be replayed under a fresh
timestamp. The comparison is constant-time.

Events are normalised into the same internal shape the ledger already consumed,
so `webhooks.service.ts` did not change:

| Cashfree | Internal |
|---|---|
| `PAYMENT_SUCCESS_WEBHOOK` | `payment.succeeded` |
| `PAYMENT_FAILED_WEBHOOK`, `PAYMENT_USER_DROPPED_WEBHOOK` | `payment.failed` |
| `TRANSFER_SUCCESS` | `payout.paid` |
| `TRANSFER_FAILED`, `TRANSFER_REVERSED` | `payout.failed` |
| `REFUND_STATUS_WEBHOOK` | `refund.succeeded` |

Each event type carries its amount under a different key, and the adapter reads
the right one per type — taking the wrong key is how a partial refund moves the
full charge, which is a bug this codebase has already had once.

## What is verified, and what is not

**Verified:** the unit conversion in both directions, including values a float
would round; the whole money loop end to end with the provider stubbed at its
interface (create → publish → apply → accept → fund → release, creator credited
exactly, ledger summing to zero); dispute resolution moving money correctly.

**Not verified — and not claimed:** no call has been made to Cashfree with real
credentials. Endpoints, request shapes and the signature scheme are written to
Cashfree's documented API but have never been exercised against the sandbox.
Treat the adapter as **ready to test, not tested.**

## What *is* tested, and how

Everything on our side of the provider boundary now runs end to end. The e2e
suites (`test/payment-lifecycle.e2e-spec.ts`, `test/payout-lifecycle.e2e-spec.ts`)
drive the application into creating a real order through `MockPaymentProvider`,
then build a Cashfree-shaped webhook **from the order the application actually
asked for** and sign it with the documented HMAC scheme. The real
`CashfreeProvider.verifyWebhook` authenticates it; only the outbound HTTP call
is replaced.

The mock is deliberately not a shortcut. It records what it was asked for, so a
test cannot confirm a payment for an amount nobody requested — doing that takes
a deliberate override, which is what the mismatch tests use. And it refuses to
verify webhooks itself, so the signature check cannot be mocked away.

Covered: funding, duplicate and racing deliveries, forged and tampered and
replayed signatures, wrong amount, wrong currency, unknown escrow, failed
payment and retry, release, withdrawal, settlement, failed transfer and its
reversal, and the authorization rules on all of it.

**Not covered, and not claimable:** that Cashfree accepts these request shapes,
and that their real webhooks match what we parse. Only sandbox credentials can
answer that. `scripts/verify-cashfree.ts` refuses to run without them rather
than simulating a pass.

## Contract review against the published API — 15 August 2026

The request shapes were re-read against Cashfree's current documentation rather
than against memory. Five defects, every one of which would have failed on the
first real call and none of which any local test could catch, because without
credentials the request is never sent.

| # | Defect | Consequence |
|---|---|---|
| 1 | **Payouts pointed at the V1 hosts** (`payout-gamma` / `payout-api`) while sending a V2 body under a V2 `x-api-version` | Every payout call fails. V2 is `sandbox.cashfree.com/payout` and `api.cashfree.com/payout` |
| 2 | **`order_id` was `.slice(0, 45)` of a 92-character funding key** | The key is `escrow-fund:<campaignId>:<creatorId>:<amount>`; 45 characters reaches only partway through the campaign id, so the creator and amount were cut off. Two creators on one campaign produced the **same** `order_id`, and Cashfree deduplicates on it — the second creator's payment would have collided with the first's |
| 3 | **`beneficiary_id` kept hyphens** | Cashfree allows alphanumerics, `_`, `\|` and `.` — not `-`. Every id is `creator_<uuid>`, so every one contained four hyphens and every registration would have been rejected |
| 4 | **`beneficiary_name` sent unfiltered, falling back to the user's email** | Cashfree allows only alphabets and whitespace; an email always contains `@` and `.` |
| 5 | **`customer_phone` sent as typed** | Cashfree requires a bare 10-digit number; the profile field allows 6–20 characters, so `+91…` would have been rejected |

Fixed, with tests pinning each. `providerRefFor` hashes an over-long key instead
of truncating it, which keeps the property that matters — the same funding
attempt always produces the same identifier, so a retry is the same order rather
than a second one.

Also corrected while reading: `createTransfer` mapped only `SUCCESS` and
`FAILED`, so `REJECTED`, `MANUALLY_REJECTED` and `REVERSED` — all terminal —
were reported as still in flight.

**These fixes are unverified.** They are what the documentation says, not what
the API was observed to accept. The first sandbox run is still the first real
test.

Sources: [Create Order](https://www.cashfree.com/docs/api-reference/payments/latest/orders/create) ·
[Create Beneficiary V2](https://www.cashfree.com/docs/api-reference/payouts/v2/beneficiary-v2/create-beneficiary-v2) ·
[Standard Transfer V2](https://www.cashfree.com/docs/api-reference/payouts/v2/transfers-v2/standard-transfer-v2)

### Left as an owner decision

`CASHFREE_API_VERSION` defaults to `2023-08-01`; the gateway's current version
is `2026-01-01`. The response fields we read (`cf_order_id`,
`payment_session_id`, `order_status`) are stable across both, and pinning an
older version is legitimate — but it should be a decision, not a default nobody
revisited. Set it explicitly for whatever the sandbox account is provisioned
with.

Before going live, against the Cashfree sandbox:
1. Order creation → checkout → `PAYMENT_SUCCESS_WEBHOOK` → escrow `FUNDED`.
2. Webhook signature verification with a real signed payload, and rejection of
   a tampered one.
3. Duplicate and out-of-order webhook delivery.
4. Beneficiary registration, then a transfer, then `TRANSFER_SUCCESS`.
5. A refund, including a partial one — confirm `refund_amount` is what moves.
6. Reconciliation: provider totals against `LedgerEntry`.

Nothing in the adapter reports success it did not observe; every method
surfaces the provider's own response or throws.
