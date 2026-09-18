# Provider verification

**Written for: whoever has the credentials.** Everything here needs something
this repository does not contain — a Cashfree account, or a Shopify store. The
code is finished and tested; these are the steps that turn "verified against our
reading of the contract" into "verified".

This is the only thing standing between the backend and the production gate. See
`BACKEND_PRODUCTION_GATE.md` for why.

---

## What is already proven, and what is not

| | Proven | How |
|---|---|---|
| Our verifier accepts what our construction produces | yes | unit tests, and `verify:cashfree` section 4 |
| Our verifier refuses a tampered body, a tampered timestamp, a stale delivery, an unreadable timestamp | yes | unit tests |
| Our parser reads the right amount, the right codes, the right currency | yes | 45 e2e tests against signed bodies |
| **That Cashfree signs the way we believe** | **no** | needs a real delivery |
| **That Shopify signs the way we believe** | **no** | needs a real delivery |
| **That an order we create is accepted, priced right, and readable** | **no** | needs sandbox keys |
| **That a payout reaches a beneficiary** | **no** | needs sandbox keys |
| **Which `x-api-version` this account is served** | **no** | needs sandbox keys |

The first three rows are worth having. They caught a fail-open freshness check,
a signature taken over a re-encoded string, and a Payouts version sent to the
wrong host. None of them can tell you what the provider actually does.

---

## 1. The cheapest one: a captured delivery

**You need: one real webhook delivery and its signing key. No public URL, no API
credentials, five minutes.**

This is the highest-value step and the easiest, so do it first. It closes the
two rows that matter most — whether each provider signs the way this code
believes.

Both providers show you a delivery after the fact:

- **Cashfree** — merchant.cashfree.com → Developers → Webhooks → pick a
  delivery → copy the raw payload and the `x-webhook-signature` and
  `x-webhook-timestamp` it sent.
- **Shopify** — the store's notification log, or the Partner dashboard → pick a
  delivery → copy the raw body and `X-Shopify-Hmac-SHA256`.

Put it in a file: header lines, one blank line, then the body **exactly as
sent**.

```
x-webhook-signature: fH8k...=
x-webhook-timestamp: 1758193402

{"type":"PAYMENT_SUCCESS_WEBHOOK","data":{...}}
```

> **Byte-exact matters.** The signature covers the bytes, so a body your editor
> re-indented has a different one. If the check fails, suspect the copy before
> you suspect the code — the script says as much.

Then:

```bash
cd server
CASHFREE_CLIENT_SECRET='<the key that signed it>' npm run verify:delivery -- /path/to/capture
# or, for Shopify, the store's own webhook key:
SHOPIFY_WEBHOOK_SECRET='<the store key>' npm run verify:delivery -- /path/to/capture
```

It runs the **production verifier** — `CashfreeProvider.verifyWebhook`, or
`signatureMatches` and `readOrder` — not a re-implementation.

- **exit 0** — the contract is confirmed. Record it in the gate.
- **exit 1** — a check failed, and it names which.
- **exit 3** — no key in the environment. Nothing was tested; not a pass.

A captured Cashfree delivery is always older than the five-minute replay window,
which the script expects and says so. It still compares the provider's own
signature against what this code computes over the provider's own bytes, which
is the assertion that matters.

---

## 2. Cashfree sandbox

**You need: sandbox API keys.** merchant.cashfree.com → Developers → API Keys,
with the environment switched to **Sandbox**.

```bash
cd server
CASHFREE_CLIENT_ID='...' CASHFREE_CLIENT_SECRET='...' npm run verify:cashfree
```

It refuses to run without keys (exit 3) and refuses to run when `CASHFREE_ENV`
is `production` (exit 4), because it creates real orders.

What it checks:

1. **Credentials** are accepted.
2. **Order creation** — an order comes back with a session id, the amount is the
   rupee figure we sent, and ₹100.00 did not become ₹10,000. That last one is a
   real class of bug in this domain: the provider takes rupees as a decimal
   while everything else in this codebase is BigInt paise.
3. **API version** — asks the account which of `2023-08-01`, `2025-01-01` and
   `2026-01-01` it will serve. This settles the open question in the gate: we
   send 2023-08-01, the current version is 2026-01-01, and the documentation
   lists ours as supported without a sunset date. **Move
   `CASHFREE_API_VERSION` only to a version that answered here.**
4. **Webhook verification** — runs the real verifier over a correctly signed
   delivery, then over a tampered body, a tampered timestamp, a stale delivery
   and an unreadable timestamp, and requires each to be refused. This proves
   our verifier is internally sound. It does **not** prove Cashfree signs that
   way; step 1 is what does that.
5. **Payouts** — skipped unless you pass `--payouts`, because payouts move money
   even in sandbox:

   ```bash
   CASHFREE_CLIENT_ID='...' CASHFREE_CLIENT_SECRET='...' npm run verify:cashfree -- --payouts
   ```

   Creates a test beneficiary and sends ₹1, using **V2 shapes against the V2
   host**. The two are versioned independently and reject each other's requests
   — a V2 body sent to a V1 host is the mismatch that once meant no creator
   could be paid at all.

### Finishing the payment by hand

The script cannot complete a payment; that needs a person on the hosted
checkout. It prints the `payment_session_id` and the remaining steps:

1. Open the checkout with that session id and pay with a Cashfree sandbox test
   card.
2. `GET /pg/orders/<id>` → expect `PAID`.
3. With ngrok pointed at `/api/webhooks/cashfree`, confirm the delivery arrives
   and the escrow moves `PENDING_PAYMENT` → `FUNDED`.

**Until step 3 is observed, the funding path is unverified**, whatever the
script says.

### While you are there: the checkout page's policy

`/pay/:escrowId` sends a `Content-Security-Policy-Report-Only` header. It
blocks nothing — the browser evaluates it and reports what it *would* have
blocked. Open the console during the sandbox payment above and read the
violations.

- Nothing reported → change the header name from
  `Content-Security-Policy-Report-Only` to `Content-Security-Policy` in
  `sendCheckout` and it is enforced.
- Something reported → add that origin, or better, replace `'unsafe-inline'`
  with a nonce now that you know what the page actually loads.

Do not enforce it without doing this. The first origin it gets wrong is a
payment that does not open.

---

## 3. Shopify

**You need: one development store.** partners.shopify.com → Stores → Add store
→ Development store.

1. Connect it through `POST /commerce/shops` with the store's `myshopify.com`
   domain and the webhook signing key. Admin-created webhooks are signed with a
   **per-store** key, not an app client secret — this is the single most
   commonly confused part of the integration.
2. Create `orders/paid` and `refunds/create` webhooks pointing at
   `/api/commerce/shopify/webhook` on a public URL.
3. Place a test order carrying one of the creator discount codes.
4. Confirm a `Conversion` and a `CommissionAccrual` appear for the right
   creator, at the discounted subtotal rather than the total.
5. Refund it in full and confirm the accrual becomes `CLAWED_BACK`.

Step 1 of this document covers the signature half without any of this, so do
that first and treat these steps as confirming the rest of the path.

---

## When it is done

Record the result in `BACKEND_PRODUCTION_GATE.md` — what was run, what answered,
and the date. The gate says the backend is not production ready for exactly one
reason, and this is the only thing that changes it.

Record a failure the same way. A step that did not run is not a step that
passed, and the gate is worth nothing if it says otherwise.
