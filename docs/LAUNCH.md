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

Any container host works. **No host has been chosen yet** — the image is ready,
nothing runs it.

Required environment — the server **refuses to boot** in production without
them, which is deliberate:

```
DATABASE_URL                 (pooled; not localhost)
DIRECT_DATABASE_URL          (direct; migrations only — see §3a)
JWT_SECRET                   (≥32 chars, not a dev placeholder)
TWO_FACTOR_ENCRYPTION_KEY    (≥32 chars, and NOT the same as JWT_SECRET)
REDIS_URL                    (not localhost)
PUBLIC_URL                   (https; signed receipt and earnings-proof links)
SENTRY_DSN                   (https)
CORS_ORIGIN                  (explicit, no localhost)
CASHFREE_CLIENT_ID / CASHFREE_CLIENT_SECRET
METRICS_TOKEN
SMTP_HOST / SMTP_USER / SMTP_PASS
S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY   (S3_ENDPOINT not localhost)
```

Run `npm run preflight` before `migrate:deploy`. It checks the shape of all of
the above — including the two database URLs being the right way round — without
connecting to anything, so it can run before credentials are mounted. It exits
non-zero rather than letting the migration, which is the irreversible step,
touch a misconfigured database.

That list is enforced in `src/config/env.validation.ts`. It is worth knowing
what it buys you: a production server with no SMTP credentials **will not
start**, rather than starting and dropping every OTP silently. The same is true
for object storage — without it, uploaded deliverables would live on container
disk and vanish on the next deploy.

`GET /api/health/ready` checks Postgres and Redis; point the load balancer at
it. `GET /api/health/live` is the container healthcheck and does not touch
either.

---

## 3a. Supabase — the two URLs, and the plan that matters

Supabase is the chosen Postgres. **No project exists yet.** Creating one is
about ten minutes; two things about it will bite silently if got wrong, and both
are already handled in code.

**Two connection strings, not one.** Supavisor serves the pooled connection on
**6543** in transaction mode. Migrations cannot run through it — they need a
session that survives between statements, and a transaction pooler hands the
next one to a different backend.

```
DATABASE_URL          → port 6543   the application
DIRECT_DATABASE_URL   → port 5432   prisma migrate deploy
```

`DIRECT_DATABASE_URL` is **always required**, even on a plain Postgres with no
pooler — Prisma's `env()` has no fallback and fails schema validation with
P1012 when it is unset. On plain Postgres, set it to the same value as
`DATABASE_URL`.

Prepared statements are turned off automatically behind the pooler:
`PrismaService` detects port 6543 (or an explicit `pgbouncer=true`), sets
`pgbouncer=true`, and drops `connection_limit` to 1 because the pooler *is* the
pool. Getting this wrong does not fail at startup — it produces intermittent
"prepared statement already exists" under load.

**Point-in-time recovery is a paid-plan feature.** The lower tiers take daily
backups only, which is the same recovery point the existing logical dumps
already give. **Choosing Supabase does not by itself close the PITR gap.**
Confirm PITR is enabled on the project before it holds real money — a daily
backup means up to 24 hours of settled payments at risk, and there is no
acceptable answer to a creator asking where a released payout went.

---

## 3b. Restore readiness — before the first real rupee

The tooling exists and has been exercised. What has not happened is a rehearsal
against anything production-like.

- `server/scripts/backup.sh` — `pg_dump` in custom format, self-verified,
  retention pruning.
- `server/scripts/restore.sh` — refuses to run without an explicit
  `RESTORE_TARGET_URL`, so it cannot overwrite the wrong database.
- `GET /ops/restore-check` and `GET /ops/integrity` — run both, in that order,
  before putting traffic on a restored database.

Full procedure and the recorded dev-database rehearsal: `DISASTER_RECOVERY.md`.

**What you have to do:**

1. Rehearse a restore into a fresh Supabase database, not the development one.
2. Run both endpoints against it and keep the output.
3. Schedule `backup.sh` somewhere that runs — there is no deployed environment
   for cron today, so nothing is running on a schedule.
4. Ship dumps off-machine. They currently write locally, which is the same
   single-disk failure the backup exists to survive.

**`TWO_FACTOR_ENCRYPTION_KEY` custody.** Two-factor secrets are AES-256-GCM
ciphertext under this key, it lives outside the database on purpose, and
decryption fails closed. **A restore into an environment holding a different key
locks every enrolled user out of their own account** — row counts will match,
the ledger will still sum to zero, and nothing will say otherwise until people
cannot sign in. Back the key up separately from the database, record which key
was in force from when, and note that there is no rotation mechanism: changing
it orphans every enrolment.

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

## 3c. The stack, and why

Nothing here is exotic, and that is the point: the operational surface should be
the smallest thing that meets the requirements, because there is nobody on call.

| | Choice | Why this one |
|---|---|---|
| API | **Fly.io** or **Render**, container | `server/Dockerfile` runs anywhere. Both do a release step, which is what migrations need. |
| Postgres | **Supabase**, PITR plan | Already configured and CI-verified. PITR is the requirement; the plan that includes it is not optional. |
| Redis | **Upstash** | Supabase has no Redis. Pending-auth, step-up and lockouts live here; it must be a real managed instance, not a container on the API host. |
| Object storage | **Cloudflare R2** | S3-compatible, `S3_ENDPOINT` already supports it, and egress is free — deliverables are downloaded repeatedly. |
| SMTP | **Resend** or **Postmark** | Transactional only. Deliverability matters because OTPs are on this path. |
| Monitoring | **Sentry** + `/metrics` | Both already wired and required at boot. |
| Backups | Supabase PITR **+** `backup.sh` to R2 | Two mechanisms on purpose — see below. |

**Roughly $50–80/month early on**, dominated by the Supabase plan that carries
PITR. That is the line item worth paying for; the rest is close to free at this
volume.

**Why two backup mechanisms.** PITR protects against losing the database. The
logical dumps protect against losing *Supabase* — an account problem, a billing
lapse, a provider incident. They fail independently, which is the only reason to
have both.

**Scaling path.** The API is stateless, so it scales horizontally: raise
`DATABASE_CONNECTION_LIMIT` math against the pooler, not the instance count. The
scheduler claims work with `FOR UPDATE SKIP LOCKED`, so extra replicas are
already safe. The first thing to outgrow is Supabase's pooler, and the answer
then is a dedicated worker with `SCHEDULER_ENABLED=false` on the web replicas.

**The operational risks worth naming.** All of them are single-provider:
Supabase going down takes the product with it, and the logical dumps are the
only exit. Upstash losing data signs everyone out — recoverable, and worth
knowing. R2 losing objects loses deliverables that were paid for, so versioning
must be on from day one.

---

## 3d. Deployment runbook

Run in this order. Steps 1–2 are yours; 3–7 are mechanical once they exist.

**1 · Supabase project**
Create it on a plan that includes point-in-time recovery, and confirm PITR is
actually on in the dashboard — the plan alone does not enable it. Collect both
connection strings: pooled (6543) and direct (5432).

**2 · Environment**
Set every variable listed in §3. `TWO_FACTOR_ENCRYPTION_KEY` must be generated
fresh (`openssl rand -base64 48`), stored in a secrets manager, and **backed up
separately from the database** — a restore without it locks out every enrolled
user. Record the date it came into force.

**3 · Preflight**
```bash
npm run preflight
```
Checks the shape of everything, including the two database URLs being the right
way round. Connects to nothing. Exits non-zero rather than letting step 4 touch
a misconfigured database.

**4 · Migrations** — as their own release step, never on boot
```bash
docker run --rm --env-file .env <image> npm run migrate:deploy
```

**5 · Deploy the API container**
Point the load balancer at `GET /api/health/ready`. The container healthcheck is
`live` and is already in the image.

**6 · Verify, with output kept**
```
GET /api/health/ready     Postgres and Redis reachable
GET /api/health/live      process serving
GET /metrics              behind METRICS_TOKEN
GET /ops/integrity        books balance          (staff)
GET /ops/restore-check    database usable        (staff)
GET /ops/tasks/dead       scheduler is running and nothing is stuck  (staff)
```
Then send one real email and upload one real file. Both code paths have run
against MinIO and Mailpit; neither has run against a production provider.

**7 · Restore rehearsal — before the first real rupee**
Restore into a *fresh* Supabase database, not the live one. Run
`/ops/restore-check` and `/ops/integrity` against the restored copy and keep the
output. `DISASTER_RECOVERY.md` has the procedure and the row-count method.

This step is not optional. A backup nobody has restored is a belief, not a
backup.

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
9. Supabase + container host per §3c, then the runbook in §3d
10. Production restore rehearsal — §3d step 7

Step 7 is the honest definition of launch-ready. Everything before it is
preparation, and everything after it is scale.
