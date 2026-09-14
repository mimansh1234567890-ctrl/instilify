# Cashfree sandbox verification runbook

**Purpose.** Everything internal is proven. Two steps of the money loop leave the building and have never executed: the payment-gateway call and the payout call. This runbook is what turns that from "a day of guessing" into one sitting, the moment valid sandbox credentials exist.

**It contains no secret values and must never be edited to contain any.** Variable names only.

**Nothing in this document should be simulated.** `scripts/verify-cashfree.ts` deliberately **refuses to run** without credentials rather than printing a pass (`scripts/verify-cashfree.ts:57,63`). That refusal is the feature. Do not "fix" it.

---

## 0. What is already proven, so you know what you are actually testing

Do not re-test these by hand — they have automated coverage and are listed so the sandbox session stays focused on the two unproven calls.

| Already proven in `test/payment-lifecycle.e2e-spec.ts` | |
|---|---|
| duplicate webhook does nothing the second time | ✅ |
| two deliveries of the same event racing → funds once | ✅ |
| wrong secret refused · body altered after signing refused | ✅ |
| replay of a valid body under a fresh timestamp refused | ✅ |
| no signature refused · malformed JSON refused even when signed | ✅ |
| amount the order was never created for refused | ✅ |
| currency the escrow is not denominated in refused | ✅ |
| funds from the merchant order id when `order_tags` are missing | ✅ |
| a stale failure arriving late does not un-fund a paid escrow | ✅ |

The e2e suite runs the **real** `CashfreeProvider.verifyWebhook` against payloads the mock signs with the real scheme. Only the outbound HTTP call is substituted.

**So the sandbox session is testing exactly two things: does Cashfree accept our requests, and does its real webhook verify.**

---

## 1. Environment variables — names only

| Variable | Class | Notes |
|---|---|---|
| `CASHFREE_CLIENT_ID` | **REQUIRED** | from the merchant dashboard |
| `CASHFREE_CLIENT_SECRET` | **REQUIRED** | never log, never commit |
| `CASHFREE_ENV` | REQUIRED | `sandbox` here; `production` only in production |
| `CASHFREE_API_VERSION` | OPTIONAL | **see §2 — the default needs a decision before the first call** |
| `CASHFREE_PAYOUT_API_VERSION` | OPTIONAL | defaults to `2024-01-01` |
| `CASHFREE_RETURN_URL` | REQUIRED | where the payer lands after checkout |
| `PUBLIC_URL` | REQUIRED | must be a **public HTTPS** origin — the webhook cannot reach localhost |

Base URLs are not configurable and are correct as written, verified against the current documentation on 14 Sep 2026:

| | Sandbox | Production |
|---|---|---|
| Payment Gateway | `https://sandbox.cashfree.com/pg` | `https://api.cashfree.com/pg` |
| Payouts v2 | `https://sandbox.cashfree.com/payout` | `https://api.cashfree.com/payout` |

---

## 2. Decide the API version before the first call ⚠️

`cashfree.provider.ts:198` defaults `x-api-version` to **`2023-08-01`**.

Checked against Cashfree's own documentation on 14 Sep 2026: the current Payment Gateway version is **`2026-01-01`**, and `2023-08-01` is listed among *previous* versions — documented, but not what a new integration should be built on.

This was left deliberately rather than bumped silently, because a version change alters response shapes and is an owner's decision, not a refactor. **But it has to be made before the first call, not discovered by it.**

Two options:

- **Set `CASHFREE_API_VERSION=2026-01-01`** and run §4 first — if order creation and the webhook both pass, keep it and change the default.
- **Leave `2023-08-01`** and confirm with Cashfree support that it is still served for new merchant accounts.

Whichever is chosen, record the answer here.

---

## 3. Pre-flight

```
cd server
npm run preflight          # refuses to proceed on a half-configured environment
npx prisma migrate deploy
```

`env.validation.ts` already rejects an `S3_ENDPOINT` pointing at localhost in production and requires `SENTRY_DSN` in production. Expect it to complain about anything genuinely missing.

---

## 4. The one command

```
npx ts-node scripts/verify-cashfree.ts
```

It refuses to run without credentials, and refuses to run against production at all, because it creates real orders.

**Capture its full output.** That output is the evidence that the provider boundary was crossed, and it is the only artefact that can change the status in `docs/PRODUCTION_READINESS_MATRIX.md` from RED.

---

## 5. What to verify, in order

### 5.1 Order creation — *currently UNVERIFIED*
- A `POST /pg/orders` succeeds with our headers (`x-client-id`, `x-client-secret`, `x-api-version`).
- **Amount is sent as rupees in decimal, not paise.** This is the sharpest edge in the integration: the ledger is paise-BigInt everywhere and Cashfree takes a decimal. The conversion lives in `cashfree.provider.ts` and nowhere else. **Confirm on the dashboard that a ₹1,000 order reads ₹1,000 and not ₹100,000.**
- `order_id` is a hash when the funding key is too long. Two creators on the same campaign must produce **different** order ids — this previously collided and is the defect most likely to reappear.

### 5.2 Checkout session
- The payment session id comes back and the hosted checkout opens.
- `CASHFREE_RETURN_URL` lands the payer somewhere real.

### 5.3 Test payment
Use Cashfree's sandbox instruments. Run **all four** outcomes — each has a distinct escrow consequence:

| Outcome | Expected |
|---|---|
| success | escrow `PENDING_PAYMENT` → `FUNDED`, ledger posted |
| failure | escrow stays `PENDING_PAYMENT`, `escrowStatus.lastPaymentFailed` true, **same row payable again** |
| user cancels | same as failure |
| abandoned / expired | escrow untouched; nothing posted |

### 5.4 The webhook — the single most important step
Verified against the official documentation on 14 Sep 2026, and our implementation matches it exactly:

- headers `x-webhook-signature` and `x-webhook-timestamp` — `webhooks.controller.ts:61-62` ✅
- signed string is `timestamp + rawBody` — `cashfree.provider.ts:485` ✅
- HMAC-SHA256, **base64** — `:484-486` ✅
- signature computed over the **raw** body, not the parsed one — the raw-body hook is preserved in `app-setup.ts` ✅
- constant-time compare — `:491` ✅
- timestamp freshness window — `:479-482` ✅

**So the only thing left to observe is that a genuine Cashfree signature verifies.** If it does not, suspect body parsing before the signature check, not the algorithm.

Confirm: the webhook URL registered in the dashboard is `<PUBLIC_URL>/api/webhooks/cashfree` over HTTPS.

### 5.5 Escrow and ledger
- Escrow becomes `FUNDED` only on the webhook, never on the redirect.
- `GET /reconciliation` still reports healthy.
- Run `/ops/integrity` — 21 invariants, expect 0 critical.

### 5.6 Release
- Approve a milestone, release it, confirm the creator's ledger balance moves and `ESCROW_HELD` draws down.
- This half is already proven in e2e; you are confirming it still holds on provider-funded money.

### 5.7 Payout — *currently UNVERIFIED*
The independent second half. `cashfree-payouts.service.ts`.

- `POST /payout/beneficiary` succeeds. **`beneficiary_id` must contain only alphanumerics, `_`, `|`, `.`** — ours is `creator_<uuid>` with hyphens stripped (`:108`). **`beneficiary_name` accepts only alphabets and whitespace** (`:37`). Both were contract defects fixed blind from the docs and neither has been observed accepting.
- A transfer is created and returns a transfer id.
- **A transfer being *accepted* is a queue acknowledgement, not a settlement.** Confirm the `Withdrawal` stays `PENDING`/`PROCESSING` until the settlement webhook arrives. The system already refuses to write `COMPLETED` on acceptance; verify the provider agrees about when settlement happens.
- Force a failure (invalid account) and confirm the money is credited back exactly once.

### 5.8 Refund
- Issue a refund, confirm `refund.succeeded` arrives and `ESCROW_HELD` is debited.
- Confirm the escrow becomes `REFUNDED` **only** on that webhook, not when the provider accepts the request.

---

## 6. Failure cases worth forcing while you have credentials

These cost nothing extra in the same session and are the ones that will otherwise first appear in production:

1. Wrong secret in the webhook → rejected.
2. The same webhook delivered twice → funds once.
3. A webhook for an unknown order → rejected loudly, event marked FAILED, retried.
4. Provider timeout — `PROVIDER_TIMEOUT_MS` is 20s (`cashfree.provider.ts:63`); confirm a hang becomes an error rather than an open request.
5. Network failure mid-order → no phantom escrow.

---

## 7. Evidence to capture

Attach to the commit that flips the matrix:

- [ ] full output of `verify-cashfree.ts`
- [ ] the `x-api-version` decided in §2, and why
- [ ] a dashboard screenshot showing **one order with the correct rupee amount**
- [ ] the raw webhook body and headers of one successful payment (**redact the signature**)
- [ ] escrow row before and after — `PENDING_PAYMENT` → `FUNDED`
- [ ] `GET /reconciliation` output afterwards
- [ ] one payout transfer id and its settlement webhook
- [ ] one forced failure of each kind in §6

Until every box is ticked, the correct description of this product remains: **every step of the money loop is verified except the provider call itself.**
