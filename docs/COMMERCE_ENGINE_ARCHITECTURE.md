# Instilify — commerce engine architecture

**Date:** 18 September 2026 · **Branch:** `org-roles-and-reliability`

## The problem, stated precisely

Instilify has a complete affiliate commission engine and no way for a sale to
reach it.

Everything downstream of "a sale happened" is built and tested: commission terms
per campaign, per-creator rate overrides, promo codes with redemption limits, a
committed pool with a ceiling that cannot be raced past, accrual states
(PENDING → CONFIRMED → RELEASED), clawback that refuses to reverse a commission
already paid, maturity confirmation on a nightly job, and settlement through a
released escrow. `AffiliateTerms`, `AffiliateOverride`, `PromoCode`,
`Conversion` and `CommissionAccrual` all exist, with 25 passing e2e cases.

The only two ways a sale can get in are:

- `POST /affiliate/codes/:code/redeem` — the brand's own server, authenticated
  with a brand JWT.
- `POST /t/:code/convert` — the brand's own server, authenticated with a
  per-link key.

Both require the brand to **write and operate backend code**. Most brands will
not. So the engine is, in the precise sense this audit uses:

> **BUILT BUT DISCONNECTED.**

Nothing observes a refund either. `clawBack` exists and must be called by hand.

## What already composes

| Need | Exists as | Notes |
|---|---|---|
| Commission rules | `AffiliateTerms` + `AffiliateOverride` | bps, per-creator override, committed pool |
| Creator enrolment | `PromoCode` issued to a creator on a campaign | status, redemption limit, expiry |
| Tracking identity | `TrackingLink` + short code + per-link key | clicks and unique-click window already recorded |
| Attributed sale | `Conversion` | exactly one of `trackingLinkId` / `promoCodeId`, `externalId`, `revenuePaise` |
| Commission | `CommissionAccrual` | pool ceiling claimed conditionally; states and clawback |
| Settlement | `POST /affiliate/payouts/settle` | paid through a released escrow, so it lands in the ledger |
| Webhook identity | `WebhookEvent` | **`provider` is a free string with `@@unique([provider, eventId])`** |
| Signature checking | `timingSafeEqual` against a computed HMAC | the pattern is used in ten places |
| Money | BigInt paise, double-entry ledger, 21 nightly invariants | nothing new needed |

The row that matters most is `WebhookEvent`. It was built for Cashfree and is
already provider-agnostic, so a commerce webhook needs **no new idempotency
infrastructure** — only a different value in a column that is already a string.

## The one missing primitive

Not "Shopify". Not `Product`, `Variant`, `Catalog`, `Cart` or `OrderLine`.

> **A shop identity: a verified mapping from an external store to a brand, with
> the secret that store signs its webhooks with.**

Everything else composes from what exists. Once a webhook can be proved to have
come from a store that belongs to a brand, the order it carries can be resolved
to a promo code, and `AffiliateService.redeem(code, brandId, …)` — a plain
service method already taking a `brandId` — does the rest. A refund webhook
reaches `clawBack(code, externalId, brandId, reason)` the same way.

One primitive; the whole engine downstream of it already works.

### Why `Order` is not a new model

`Conversion` already is the order, once attributed: it carries the merchant's
own id for the sale (`externalId`), the money (`revenuePaise`), the time, and
the creator it belongs to. What it lacks is a link to the store — which the
shop primitive supplies — and line items, which the MVP does not need because
commission is calculated on order revenue.

An order Instilify cannot attribute to a creator is not Instilify's business to
store. Not modelling it is a privacy decision as much as a scope one.

## Data model

One new model. Deliberately.

```
Brand (User)
  └── CommerceShop          provider, external shop domain, signing secret (encrypted), status
        └── (nothing)       orders arrive, are attributed, and become Conversions
```

| Field | Why |
|---|---|
| `brandId` | who gets credited, and whose campaigns the codes belong to |
| `provider` | `shopify` today; the column exists so the second one is not a migration |
| `externalId` | the `myshopify.com` domain, unique per provider |
| `secretEnc` | encrypted at rest under the same key the social tokens use |
| `status` | `CONNECTED` / `DISCONNECTED`, so an uninstall stops attribution without deleting history |

What is deliberately **not** stored: customers, emails, addresses, phone
numbers, line items, product titles, or anything else the order payload carries.
Instilify needs an order id, an amount, a currency and a discount code. Storing
more would be collecting a merchant's customer list for no purpose.

## Webhook architecture

```
POST /commerce/shopify/webhook
  ↓  X-Shopify-Shop-Domain          → find the shop, and the brand behind it
  ↓  X-Shopify-Hmac-SHA256          → HMAC-SHA256 of the RAW body, base64, timing-safe
  ↓  X-Shopify-Webhook-Id           → WebhookEvent(provider='shopify', eventId=…) claim
  ↓  X-Shopify-Topic                → orders/paid | refunds/create
  ↓  attribute                      → a discount code that is one of ours
  ↓  AffiliateService.redeem(...)   → the existing engine
```

Header names are from Shopify's own documentation, not from memory:
`X-Shopify-Topic`, `X-Shopify-Shop-Domain`, `X-Shopify-Hmac-SHA256`,
`X-Shopify-Webhook-Id`, `X-Shopify-Event-Id`, `X-Shopify-API-Version`,
`X-Shopify-Triggered-At`. The signature is a base64 HMAC-SHA256 over the raw,
unparsed body — the application already preserves a raw body for Cashfree, so
the express plumbing exists.

**Order of operations is the safety property.** Identity, then signature, then
idempotency claim, then any financial effect. No money moves before the delivery
has been proved unique.

### Which secret

A merchant creating webhooks in **Settings → Notifications** gets a per-store
signing key, shown there, distinct from any app client secret. That is what the
MVP uses, and it is why this is buildable now: **no Partner app, no OAuth, no
app review.** A brand pastes two strings.

An OAuth install would replace the paste with a button and is worth doing later.
It is not what stands between this engine and its first sale.

## Attribution model

**Discount code only, and at most one.**

A Shopify order carries `discount_codes[]`. If exactly one of them is a
`PromoCode` on a campaign belonging to this shop's brand, that is the
attribution. If none is, the order is ignored — it was not creator-led. If two
or more are, the order is recorded as ambiguous and **nothing is credited**.

Why not clicks, for the MVP:

- A code survives cross-device, incognito, cookie loss and ad blockers. A click
  does not.
- `LinkClick` exists but nothing carries a click id into a Shopify checkout, so
  link attribution needs a new identifier threaded through a surface Instilify
  does not control.
- A code is auditable. Both sides can see which code was typed; neither can see
  a cookie.

Why never split silently: a commission is money, and guessing a division between
two creators is worse than declining to guess. The ambiguous case is visible so
a brand can settle it deliberately.

Last-touch, first-touch, time-decay and split models are all **BUILD LATER**,
and none of them is reachable before a click identity exists.

## Commission model

Unchanged. The order supplies `externalId` (Shopify's order id) and revenue; the
existing engine supplies everything else:

```
revenue × rateFor(terms.commissionBps, override?.commissionBps)
  → accrualFor(earned, { funded, accrued, released })   ← pool ceiling
  → CommissionAccrual PENDING
  → payableAt
  → confirmMatured (nightly)
  → settle through a released escrow
```

Which revenue figure: **the order subtotal after discounts, excluding shipping
and tax.** A creator's commission should not be levied on the brand's shipping
cost or on money owed to a tax authority. Shopify calls this
`current_subtotal_price`.

## Refund and clawback

`refunds/create` carries the order id and the refunded amount.

- Full refund → `clawBack(code, externalId, brandId, reason)`.
- Partial refund → **not implemented in the MVP.** The existing clawback is
  all-or-nothing, and a proportional reversal is a real change to a financial
  state machine that deserves its own design rather than being smuggled in.
  Partial refunds are recorded and flagged, not acted on.
- Commission already RELEASED → the existing code already refuses, and says so:
  recovering paid money is a refund, not a clawback, and has to go through the
  escrow it was released from. That behaviour is correct and is left alone.

## Fraud

| Vector | Position |
|---|---|
| Creator buys through their own code | Detectable only with customer identity, which is deliberately not stored. **Accepted and documented**, not silently ignored. |
| Duplicate webhook | Closed by `WebhookEvent` and by `externalId` deduplication inside `redeem`. |
| Replayed old order | Closed by the same `externalId` check. |
| Forged order | Closed by the HMAC. |
| Code sharing beyond the creator's audience | A commercial reality, not a bug. `maxRedemptions` bounds it. |
| Refund abuse (buy, earn, refund) | Bounded by the maturity window: a commission is PENDING until `payableAt`, and a clawback before that costs nothing. |

## Privacy

| Boundary | What crosses |
|---|---|
| Shopify → Instilify | order id, subtotal, currency, discount codes, refund amount. The rest of the payload is read and discarded, never persisted. |
| Instilify → brand | their own data |
| Instilify → creator | that a sale happened, and what it earned. **Never the customer.** |
| Logs | no payload bodies; the webhook row stores the payload for evidence and is subject to the same retention as the Cashfree ones |

## Failure and reconciliation

| Failure | State | Recovery |
|---|---|---|
| Signature invalid | nothing written | 401; Shopify retries; a genuinely wrong secret needs the brand to fix it |
| Duplicate delivery | `WebhookEvent` claim refuses | answered as duplicate, no second commission |
| Out-of-order (refund before order) | no conversion to claw back | recorded, flagged, and reconcilable once the order arrives |
| Crash mid-processing | `WebhookEvent` is RECEIVED | Shopify's retry finds it and reprocesses |
| Missing webhook entirely | no conversion | **BUILD LATER**: a reconciliation pull against the Orders API needs OAuth |
| Shop disconnected | attribution stops | history kept; existing accruals unaffected |

Shopify retries a failed delivery for up to 48 hours. That is the recovery
mechanism for everything except a webhook that was never sent, which needs a
pull and therefore needs OAuth.

## Scope

**BUILD NOW** — the vertical slice that makes the engine reachable:
shop connect/disconnect, signed order webhook, code attribution, commission
through the existing engine, refund → clawback.

**BUILD LATER** — OAuth install; a reconciliation pull; click attribution with a
real click identity; partial-refund proportional reversal; product-level
commission rules; a second provider (WooCommerce, which posts a similar webhook).

**DO NOT BUILD YET** — product and variant mirroring, storefronts, inventory,
multi-currency conversion (the engine is INR throughout and faking FX would be
worse than refusing non-INR orders), split attribution, and a rules engine for
commission eligibility.

## What cannot be verified here

Same boundary as Cashfree, and stated the same way: no Shopify store, no public
HTTPS origin. The signature verifier can be tested against payloads signed with
a known secret — which proves the verifier, not the provider. **Nothing in this
document may be reported as provider-verified until a real store has sent a real
webhook to a real origin.**
