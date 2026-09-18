# Instilify — commerce engine red team

**Date:** 18 September 2026 · **Target:** the commerce layer added in `68b59ba`

## Executive summary

Three confirmed defects, all in code written the same day, all of which lose or
duplicate a creator's money. All three share one root cause: **an identity that
did not include the store**.

| | Defect | Cost |
|---|---|---|
| **C-1** | Two unrelated stores sending the same `X-Shopify-Webhook-Id` — the second sale answered `duplicate` and silently dropped | a creator's commission, lost |
| **C-2** | One brand with two stores, both numbering orders from 1 — the second genuine sale deduplicated away | a creator's commission, lost |
| **C-3** | One order delivered twice naming two different codes — **two conversions, two commissions, one sale** | a brand paying twice |

C-3 is the serious one, and it is the exact confusion the brief names: **webhook
deduplication is not economic idempotency.** Deduplicating the *delivery*
perfectly still let one economic order become two commissions, because the
engine's identity for a sale was `(promoCode, externalId)` and a second code
opens a second scope.

Everything else held, including under load: the pool ceiling survived twenty
simultaneous orders, the payload could not name its own commission, repeated and
concurrent refunds clawed back once, and no customer data reached the database.

## Current architecture, traced rather than assumed

```
X-Shopify-Shop-Domain   → CommerceShop → brandId          identity
X-Shopify-Hmac-SHA256   → HMAC-SHA256(raw bytes), base64   authenticity
X-Shopify-Webhook-Id    → WebhookEvent(provider, eventId)  delivery identity
X-Shopify-Topic         → orders/paid | refunds/create     routing
discount_codes[]        → PromoCode on this brand          attribution
                        → AffiliateService.redeem          economics
                        → CommissionAccrual                money
```

Nothing touches money before the claim.

## Economic invariants, and what enforces each

| Invariant | Enforced by | Proven by |
|---|---|---|
| One delivery, one processing | `WebhookEvent @@unique(provider, eventId)`, with the **shop in the event id** | 20 identical, 20 simultaneous |
| One order, one conversion | `Conversion @@unique(shopId, externalId)` | one order under two codes |
| One order number per store | the sale key qualified by the shop | two stores both numbering from 1 |
| Commission ≤ pool | the existing conditional pool claim | 20 simultaneous orders against a two-order pool |
| One refund, one clawback | `clawBack` status guard | three refund ids, sequential and concurrent |
| The payload does not set economics | nothing reads a money field from it | seven injected fields ignored |

## Findings

### C-1 — one store could block another

`provider: 'shopify'` for every store made the delivery identity
`('shopify', webhookId)`. Shopify does not coordinate `X-Shopify-Webhook-Id`
between merchants, so two stores can present the same id and the second was
answered `duplicate` — its sale silently swallowed.

**Fixed** by putting the shop in the event id: `` `${shopId}:${webhookId}` ``.
No migration; `WebhookEvent.provider` stays a clean label for querying.

### C-2 — two stores of one brand collided on an order number

`Conversion` already carried `@@unique([promoCodeId, externalId])`, written for
the API path where the brand supplies the id and owns its uniqueness. An order
number is not that: it is unique only inside the store that issued it.

**Fixed** by qualifying the stored id with the shop, which makes the existing
constraint true again. The merchant's own number is kept in the conversion's
metadata so a brand reconciling by hand has something to match on.

This one was fixed, then reverted mid-mission on the reasoning that the identity
belonged in a column rather than a string — which broke it again, because the
pre-existing `(promoCodeId, externalId)` constraint then rejected the second
store's order. Both are needed and neither is the other. The test caught the
regression immediately; the reasoning was wrong and the test was not.

### C-3 — one order, two creators paid

`redeem` deduplicates on `(promoCodeId, externalId)`. A *different* code opens a
different deduplication scope, so the same order delivered twice naming two
creators produced two conversions and two commissions for one purchase.

**Fixed** at the database: `Conversion.shopId` plus
`@@unique([shopId, externalId])`. The constraint decides; a P2002 is read as
"already attributed", not as a fault. `redeem`'s own pre-check is scoped to the
shop as the cheap half, but the constraint is the half that cannot be raced.

`shopId` is nullable and Postgres treats NULLs as distinct, so this constrains
only sales that arrived through a store. That is the intent rather than an
oversight — two brands reporting their own order "1001" through the API are two
different sales, and always were.

## Attacks that found nothing

Each of these is a result, not a gap.

| Attack | Outcome |
|---|---|
| Forged signature | 401, nothing written — not even a webhook row |
| Unknown store | 401, indistinguishable from a forged signature |
| Disconnected store | 401; commissions already earned untouched |
| Second brand claiming a connected domain | 409 at the unique index |
| Delivery id reused with a *different* order | `duplicate`; the second order is not processed under the first's claim |
| Another brand's creator code on this store's order | `unattributed` |
| Two of our codes on one order | `ambiguous`; nobody credited, no conversion |
| Payload naming its own commission, creator or revenue | ignored; commission derived from the rules and the subtotal |
| Negative, non-numeric, empty or exponent-notation subtotal | nothing created |
| Zero-value order | no commission invented |
| Foreign currency | ignored rather than converted |
| Pool ceiling, 20 simultaneous orders | `accruedMinor ≤ committedPoolMinor`, and equal to the sum of accruals |
| Same refund under three delivery ids, sequential | one clawback |
| Same refund under three delivery ids, concurrent | one clawback |
| Refund for an order never seen | `unattributed`, no failure |
| Unsupported topic | `unsupported`, no economic path reached |
| Customer email, address, line items, product titles | absent from the conversion row |

## Deliberate limitations, stated rather than hidden

- **Partial refunds do not reverse anything.** Each refund is compared to the
  order total on its own, so five refunds of ₹1,000 against a ₹5,000 order never
  trigger a clawback — each is `ambiguous`. Cumulative partial refunds are
  therefore **not** tracked toward a full reversal. The existing clawback is
  all-or-nothing and a proportional reversal changes a financial state machine;
  it belongs in its own design.
- **Refund after payout** is refused by `clawBack` itself, which says that
  recovering released money is a refund rather than a clawback and has to go
  through the escrow it came from. No receivable is created and no balance goes
  negative. That is the existing behaviour and it was not changed here.
- **Self-referral is undetectable** by design: detecting a creator buying
  through their own code needs customer identity, which is deliberately not
  stored.
- **Signing keys cannot be rotated** except by reconnecting the store, which
  replaces the key in place. There is no dual-key transition window.
- **Order cancellation** is not subscribed to. Only `orders/paid` and
  `refunds/create` are.

## External verification

**BLOCKED.** No Shopify store, no public HTTPS origin. Every test signs its own
payloads with a known key, which proves the verifier and the economics — not the
provider.

| Claim | State |
|---|---|
| Header names, HMAC procedure, per-store admin signing key | DOCUMENTED (shopify.dev, fetched) |
| Verifier matches that contract | CODE-COMPATIBLE |
| Signature, idempotency, attribution, commission, refund | LOCALLY-TESTED |
| A real store delivering a real webhook | **NOT EXTERNALLY VERIFIED** |

## Test quality

Every fix was proven by removing it and watching the original failure return:

| Removed | Result |
|---|---|
| Shop from the delivery id | cross-store blocking returns |
| Shop from the sale key | two stores collide on order 1 |
| `shopId` from the conversion | two creators paid for one order |
| The signature check | the forged-signature test fails |

31 commerce e2e cases. The direct affiliate API path was re-run to confirm the
change to `redeem` did not alter it: 67 tests across affiliate,
affiliate-settlement and commerce, all passing.
