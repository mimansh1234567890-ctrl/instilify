# Instilify — the steps only you can take

**Date:** 15 August 2026 · **HEAD:** `f9ca060`

Everything in this file needs an account, a credential or a human decision. None
of it can be done from a coding session, which is the only reason it is a
document rather than a commit.

The engineering state is in [FINAL_AUDIT.md](FINAL_AUDIT.md). Short version: the
money spine is real and tested to the provider boundary; the product cannot yet
take a rupee.

---

## 0. Today, before anything else

**Nine commits exist on one disk.** The only remote is
`~/Projects/instilify-backup.git`, which is on the same machine as the working
tree. A dead laptop is a dead product.

```bash
gh auth login
gh repo create instilify --private --source=. --push
```

The secret scan is clean and `.env` is gitignored. This is safe to run now.

---

## 1. `eas init` — two minutes, unblocks two things

`app.json` has no `extra.eas.projectId`. Without it:

- **the app cannot be built for either store at all**, and
- `getExpoPushTokenAsync` refuses, so push registration reports
  "run `eas init`" and stops (see `lib/push.ts`).

```bash
npx eas init          # writes extra.eas.projectId into app.json
npx eas build --profile development --platform android
```

`eas.json` now sets `EXPO_PUBLIC_API_URL` per profile — development points at
`localhost:3001`, preview at staging, production at the live API. Before this,
every build fell back to the production host baked into `lib/api.ts`, so a
preview build talked to production.

A **development build** is also what push needs: Expo Go dropped remote push
support, so notifications cannot be tested in it at all.

---

## 2. Cashfree sandbox — the one that unblocks the most

Four separate things are waiting on this single account:

| Waiting on it | Why |
|---|---|
| Any payment at all | No call has ever been made |
| The checkout screen | Needs a `payment_session_id` from a real order |
| `TRANSFER_SUCCESS` vs `status_code === COMPLETED` | Their docs conflict with their own sample; only a real transfer settles it |
| Whether PG and Payouts share credentials | Cashfree sometimes issues two pairs |

```bash
# server/.env
CASHFREE_CLIENT_ID="…"
CASHFREE_CLIENT_SECRET="…"
CASHFREE_ENV="sandbox"
CASHFREE_RETURN_URL="https://<your-staging-host>/payment-return"
```

Then, and this is the moment the product becomes real:

```bash
cd server && npx ts-node scripts/verify-cashfree.ts
```

It **refuses to run without credentials** rather than simulating a pass, and
refuses to run against production because it creates real orders.

**Expect it to find problems.** Five contract defects were already fixed by
reading Cashfree's documentation this week — wrong refund identifier, wrong
payout host, wrong webhook shape, wrong id, wrong API version. Code written from
documentation has a real error rate, and this script is the first thing that has
ever tested ours against the actual API.

### Also needs a public HTTPS webhook URL

Cashfree posts to a URL it can reach; `localhost` is not one. Either deploy
staging first (§3) or tunnel:

```bash
npx localtunnel --port 3001     # or ngrok http 3001
```

Register `<public-url>/api/webhooks/cashfree` in the Cashfree dashboard.
Until a webhook can arrive, **no escrow will ever reach FUNDED** — that
transition happens only in the webhook handler, by design.

---

## 3. Staging deployment

`server/Dockerfile` is production-ready: non-root, healthcheck on
`/api/health/live`, and **migrations deliberately not in `CMD`** — running them
on boot races every replica on a scale-up and turns a failed migration into a
crash loop.

Run them as their own release step:

```bash
docker run --rm --env-file .env <image> npm run migrate:deploy
# only then roll out the new image
```

Any container host works. Required environment — the server **refuses to boot**
in production without them, which is deliberate:

```
DATABASE_URL          (not localhost)
JWT_SECRET            (≥32 chars, not a dev placeholder)
CORS_ORIGIN           (explicit, no localhost)
CASHFREE_CLIENT_ID / CASHFREE_CLIENT_SECRET
METRICS_TOKEN
SMTP_HOST / SMTP_USER / SMTP_PASS
S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY   (S3_ENDPOINT not localhost)
```

That list is enforced in `src/config/env.validation.ts`. It is worth knowing
what it buys you: a production server with no SMTP credentials **will not
start**, rather than starting and dropping every OTP silently. The same is true
for object storage — without it, uploaded deliverables would live on container
disk and vanish on the next deploy.

`GET /api/health/ready` checks Postgres and Redis; point the load balancer at
it. `GET /api/health/live` is the container healthcheck and does not touch
either.

---

## 4. Checkout — only after §2 works

Cashfree returns a `payment_session_id` that only their SDK can open; there is
no hosted URL in the standard order flow. Two routes, and it is your call:

| | Native SDK (`react-native-cashfree-pg-sdk`) | Payment Links API |
|---|---|---|
| Checkout quality | Better | Worse (leaves the app) |
| Needs a dev build | Yes | No |
| Extra dependency | Yes | No |
| Can be tested in Expo Go | No | Yes |

The pending-payment state the checkout hands back to is already built and
tested: the escrow sits `PENDING_PAYMENT`, the app polls
`GET /wallet/escrow/:id/status`, and it shows success **only** when the server
confirms — never on returning from the sheet. That is the part that usually goes
wrong, and it is done.

---

## 5. Accounts, each about ten minutes

| Variable | For | Consequence while empty |
|---|---|---|
| `SENTRY_DSN` | Error monitoring | Production breaks and nobody is told |
| `GOOGLE_CLIENT_ID` / `SECRET` | Google sign-in | Button says "not configured" |
| `EXPO_ACCESS_TOKEN` | Push delivery | Optional; raises send limits |

---

## 6. Legal — a real person, not a document

`docs/legal/` holds **unreviewed drafts** of terms, refund policy and grievance
redressal.

Under India's IT Rules 2021 a grievance officer is **legally required**, must be
named publicly with contact details, and must be a real person who reads the
inbox. Money is held on other people's behalf here, so this is not paperwork to
do later.

---

## 7. On a phone, before anyone else sees it

Roughly twenty screens have been built and verified only at the data layer —
every field they read is asserted to exist and be correct (106 live
assertions), and **nothing about how they look or feel has ever been observed.**
Layout, gestures, keyboard behaviour, dark mode, small screens: all unknown.

---

## The order

1. GitHub push — today
2. `eas init` + a development build
3. Cashfree sandbox keys + a public webhook URL
4. `verify-cashfree.ts`, and fix whatever it finds
5. Staging deploy, app pointed at it, opened on a phone
6. Checkout, once §2 has proven an order can be created
7. One real sandbox deal end to end: order → checkout → webhook → FUNDED →
   release → payout
8. Sentry, legal review, grievance officer

Step 7 is the honest definition of launch-ready. Everything before it is
preparation, and everything after it is scale.
