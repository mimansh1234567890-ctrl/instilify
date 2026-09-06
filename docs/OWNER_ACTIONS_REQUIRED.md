# Owner actions required

Everything here needs an account or a credential that only the owner can
create. None of it is engineering work, and none of it can be worked around by
writing more code.

**Never paste a secret into a chat, a commit, or a source file.** Put them in
`server/.env`, which is git-ignored (verified with `git check-ignore`).

---

## 1. Cashfree — blocks all money

| | |
|---|---|
| **Variables** | `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_RETURN_URL` |
| **Where** | merchant.cashfree.com → Developers → API Keys, environment switched to **Sandbox** |
| **Why** | The adapter, webhook verification, payouts and reconciliation are written and have never executed. No rupee has moved. |
| **Environment** | Sandbox first. Never run the verification script against production — it creates real orders, and the script refuses to. |
| **Then run** | `CASHFREE_CLIENT_ID=x CASHFREE_CLIENT_SECRET=y npx ts-node --transpile-only -P tsconfig.json scripts/verify-cashfree.ts` |

Also needs a **public HTTPS URL** for the webhook — ngrok is enough to start.
Without it the signature path stays unexercised.

**A decision only you can make:** Cashfree's `payment_session_id` is opened by
their native SDK, which cannot run in Expo Go. Their payment-links API returns
an openable URL instead. Fewer dependencies, slightly worse checkout. Pick one
before the checkout sheet is built.

## 2. GitHub — blocks not losing this

| | |
|---|---|
| **Command** | `gh auth login` (interactive; cannot be run from a non-interactive session) |
| **Why** | The only remote is a bare repo on this same disk. One disk failure loses everything. |
| **Then** | `gh repo create instilify --private --source=. --push` |

Secret scan is clean. The push is ready.

## 3. Hosting — blocks everything being real

| | |
|---|---|
| **Needs** | A host (Fly / Render / Railway), managed Postgres, managed Redis, a secret store |
| **Why** | Nothing is deployed. No staging URL means no webhook URL, which is what blocks Cashfree. |
| **Note** | Run `npm run migrate:deploy` as a release step. It is deliberately **not** in the Docker `CMD` — every replica would race on scale-up and a failed migration would look like a crash-looping app. |

## 4. Object storage — blocks files surviving a deploy

| | |
|---|---|
| **Variables** | `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT` (non-AWS only) |
| **Where** | Cloudflare R2, DigitalOcean Spaces, or AWS S3 (ap-south-1) |
| **Why** | Production **refuses to boot** without these, on purpose. Local disk means deliverables vanish on the next deploy. |
| **Also** | `S3_PUBLIC_ENDPOINT` only if the app reaches storage at a different address than the client does. On AWS/R2 leave it unset. |

## 5. Email — blocks anyone hearing about their deal

| | |
|---|---|
| **Variables** | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` |
| **Where** | Amazon SES, Postmark, or Resend. A Gmail account will get rate-limited and hurt deliverability. |
| **Why** | Eight deal events send email and are verified against a local SMTP server. Deliverability from a real relay is a different problem. |

## 6. Google OAuth

| | |
|---|---|
| **Variables** | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| **Where** | console.cloud.google.com → APIs & Services → Credentials |
| **Note** | Google sign-up currently has no brand path — a Google user always lands as a creator. Decide that before wiring it. |

## 7. Expo / EAS — blocks any store build

| | |
|---|---|
| **Command** | `eas init` (interactive) |
| **Why** | `app.json` has no `extra.eas.projectId`, so **no build can be produced at all**. |
| **Also** | `EXPO_PUBLIC_API_URL` per build profile, and `EXPO_ACCESS_TOKEN` for push. |

## 8. Monitoring

| | |
|---|---|
| **Variables** | `SENTRY_DSN`, `METRICS_TOKEN` |
| **Why** | `sentry.reporter.ts` is written and waiting. Production without error reporting means finding out from a user. |

## 9. Your phone

Thirteen screens were built and verified only at the data layer. Layout,
gestures and rendering have never been seen. `npm start`, then Expo Go.

---

## 10. Two files on instilify.com — blocks email links opening the app

`app.json` now claims `instilify.com` in `ios.associatedDomains` and an Android
intent filter with `autoVerify`. **That claim is inert until the domain answers
for it**, and neither file can be written without a credential only you have.

| | |
|---|---|
| **iOS** | `https://instilify.com/.well-known/apple-app-site-association` |
| **Needs** | Your Apple **Team ID** (developer.apple.com → Membership). The content is `{"applinks":{"details":[{"appIDs":["<TEAMID>.com.instilify.app"],"components":[{"/":"*"}]}]}}` |
| **Served as** | `application/json`, **no** `.json` extension, no redirect. iOS fetches it once at install and silently ignores anything malformed. |

| | |
|---|---|
| **Android** | `https://instilify.com/.well-known/assetlinks.json` |
| **Needs** | The **SHA-256 fingerprint of the signing certificate**, which comes from `eas credentials` after §7 — so this is blocked behind that. |
| **Check with** | `https://developers.google.com/digital-asset-links/tools/generator` |

Until both exist, a tapped link opens the browser instead of the app. Nothing
breaks — the deal emails still arrive and still say what happened, and their
button now goes somewhere rather than not rendering at all. It just goes to a
web page rather than to the screen.

## Order that gets you furthest fastest

1. `gh auth login` — one command, protects everything else
2. Cashfree sandbox + ngrok — proves the product can take money
3. A host — turns the sandbox into something real
4. S3 and SMTP — the two production paths already exercised locally
5. `eas init` — then open it on your phone
6. Sentry, Google, push

---

## A lawyer, separately

`docs/legal/` holds unreviewed drafts of terms, a refund policy and grievance
redressal. The grievance officer is **legally required** under the IT Rules
2021 and must be a real person who reads the inbox. A payment aggregator will
also ask for the refund policy during onboarding.
