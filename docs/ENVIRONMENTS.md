# Environments

Three environments, separated by configuration rather than by code. The
application is identical in each; what differs is what it is pointed at and how
strictly it validates its own configuration.

## The rule that matters

**Production never falls back to a development default.** Every convenient
default in this codebase — a localhost database, a permissive CORS origin, an
unauthenticated metrics endpoint — exists for a developer's laptop. Carrying one
into production is how a local shortcut becomes a live hole, so in production
those conveniences are boot errors.

`src/config/env.validation.ts` runs at startup via `ConfigModule.validate`. If
anything is missing or wrong, the process **refuses to start** and prints every
problem at once, rather than starting and failing at the first request that
needs the value. Verified: a production boot against local config exits 1 and
lists all seven problems together.

## What each environment requires

| Variable | dev | staging | production | Notes |
|---|:--:|:--:|:--:|---|
| `DATABASE_URL` | ✅ | ✅ | ✅ | must not contain `localhost` in production. Behind a pooler this is the **pooled** connection (Supabase: 6543) |
| `DIRECT_DATABASE_URL` | ✅ | ✅ | ✅ | **always required** — Prisma's `env()` has no fallback and fails validation with P1012 when unset. Migrations only; the **direct** port (Supabase: 5432). On plain Postgres, same value as `DATABASE_URL` |
| `DATABASE_CONNECTION_LIMIT` | ○ | ○ | ○ | per instance; defaults to 10, or 1 behind a pooler. Prisma otherwise sizes from CPU count, which exhausts `max_connections` across replicas |
| `JWT_SECRET` | ✅ | ✅ | ✅ | ≥ 32 chars; rejected in production if it looks like a placeholder |
| `REDIS_URL` | – | ✅ | ✅ | **required in production**, localhost rejected. Holds pending-auth tickets, step-up proofs, OTPs and login lockouts — without it, second-factor sign-ins cannot complete and the lockout stops counting |
| `CASHFREE_CLIENT_ID` / `CASHFREE_CLIENT_SECRET` | – | ✅ | ✅ | required in production. Stripe was removed in `20260811020000_remove_stripe_for_cashfree` — it cannot pay Indian creators out from an Indian platform |
| `TWO_FACTOR_ENCRYPTION_KEY` | – | ✅ | ✅ | required in production; ≥32 chars and **must differ from `JWT_SECRET`**. Encrypts TOTP secrets at rest. **No rotation exists** — changing it makes every enrolment undecryptable, and decryption fails closed |
| `PUBLIC_URL` | – | ✅ | ✅ | required in production, https, non-localhost. Signed receipt and earnings-proof links are built from it — the failure mode is confident, signed, permanently broken URLs |
| `METRICS_TOKEN` | – | ✅ | ✅ | required in production; the endpoint fails closed without it |
| `CORS_ORIGIN` | – | ✅ | ✅ | must be explicit and non-localhost in production |
| `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` | – | ✅ | ✅ | without these, password reset generates an OTP that is never delivered |
| `S3_BUCKET` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | – | ✅ | ✅ | without these, uploads go to container disk and vanish on the next deploy |
| `S3_ENDPOINT` | MinIO | optional | optional | set for any non-AWS S3 (R2, Spaces, MinIO). **Rejected in production if it points at localhost.** |
| `S3_PUBLIC_ENDPOINT` | `localhost:9000` | – | – | only needed when the app reaches storage at a different address than the client does. On AWS the two are the same and this stays unset. |
| `SENTRY_DSN` | – | ○ | ✅ | **required in production**, https. The reporter falls back to the console, which on a server is a place that cannot alert anyone — the failure is silent by construction |
| `TERMS_VERSION` / `PRIVACY_VERSION` | ○ | ○ | ○ | default to `2026-08-01`; bump to require re-consent |

✅ required · ○ optional · – not required

### Verifying each one

Nothing below has been run against a production provider. These are the commands
that will produce that evidence.

| Service | Verification | Failure mode if wrong |
|---|---|---|
| Postgres | `npm run preflight`, then `GET /api/health/ready` | Preflight catches shape, including the pooled and direct URLs being swapped, without connecting |
| Redis | `GET /api/health/ready` | Reports not-ready; second-factor sign-ins cannot complete |
| Object storage | Upload one real file through the app | Falls back to container disk and vanishes on the next deploy |
| SMTP | Trigger one password reset | An OTP is generated and never delivered |
| Sentry | Throw once and look for it | Errors reach a console nobody reads |
| Cashfree | `scripts/verify-cashfree.ts` | The script refuses to fake a result — see `LAUNCH.md` §2 |
| Restore | `GET /ops/restore-check` + `GET /ops/integrity` | A restore under a different encryption key locks out every enrolled user while row counts and the ledger both still look correct |

Storage and email have been exercised against MinIO and Mailpit via
`scripts/verify-infra.ts`, which proves the code paths and nothing about a
production endpoint.

## Separation

Each environment must have its **own** database, Redis, object storage bucket,
payment credentials and webhook endpoint. Nothing is shared. In particular:

- **Never point staging at the production database.** The e2e suite truncates
  tables and guards against this by refusing any database whose name does not
  contain `instilify_e2e`, but that guard only covers the test runner.
- **Payment credentials must be per-environment.** Staging uses provider test
  keys; production uses live keys. A shared key means a test transaction can
  move real money.

## Local development

```bash
cd server
docker compose up -d postgres redis   # Postgres on 5433, Redis on 6380
npx prisma migrate deploy
npm run db:seed
npm run dev
```

Non-default ports are deliberate: a host Postgres usually owns 5432 and a host
Redis 6379, and a silent connection to the wrong one is worse than a refused
connection.

## Tests

```bash
npm test                              # unit, Prisma stubbed
npm run test:e2e                      # real Postgres + Redis, throwaway database
```

The e2e suite expects `instilify_e2e` to exist:

```bash
docker compose exec postgres createdb -U instilify instilify_e2e
E2E_DATABASE_URL=postgresql://instilify:instilify_dev_2026@localhost:5433/instilify_e2e \
  npx prisma migrate deploy
```

CI provisions both as service containers.

## Not yet done

There is no deployed staging or production environment — this documents the
contract they must satisfy, not something that exists. Standing them up, with a
secret store rather than `.env` files, is the open P1 in the gap report.

---

## Development runs the production code paths

Two integrations used to be untestable locally, which meant the code that runs
in production was the code least likely to have ever run at all:

- **Object storage** fell back to local disk without credentials, so `S3Storage`
  — the class that will serve every real deliverable — was never exercised.
- **Email** silently sent nothing with an empty `SMTP_USER`, so the whole mail
  path was unobserved.

`docker compose up` now brings up **MinIO** (S3-compatible, on `:9000`, console
at `:9001`) and **Mailpit** (SMTP on `:1025`, inbox at
**http://localhost:8025**). `.env` points at both. The same SDK, the same
signing, the same code — a different endpoint.

One wrinkle worth knowing about, because it is invisible until a file fails to
load: inside compose the API reaches MinIO at `http://minio:9000`, a hostname
that resolves only on the docker network. A URL signed with it is valid and
unreachable from a phone. The signature covers the host, so it cannot be
rewritten afterwards — it has to be *signed* against the address the client
will use. That is what `S3_PUBLIC_ENDPOINT` is for. On AWS, where the app and
the client use the same address, it stays unset.

Verify both with:

```
npx ts-node --transpile-only -P tsconfig.json scripts/verify-infra.ts
```

**What this does not prove.** MinIO is not AWS and Mailpit is not a mail relay
that has to get past spam filters. This shows the *code* is correct against a
real S3 API and a real SMTP server. A production bucket and a production relay
are different endpoints with different credentials, and remain unverified until
something runs against them.

## Cashfree

Still never executed — no order, no payment, no webhook with a real signature,
no payout. `scripts/verify-cashfree.ts` is ready and **refuses to run without
credentials** rather than simulating anything:

```
CASHFREE_CLIENT_ID=xxx CASHFREE_CLIENT_SECRET=yyy \
  npx ts-node --transpile-only -P tsconfig.json scripts/verify-cashfree.ts
```

It checks credentials, order creation, the rupee-decimal amount conversion (the
place a hundredfold error would appear), and the webhook signature shape.
Completing a payment needs a human on the hosted checkout, and receiving a
webhook needs a public URL — both are printed as remaining steps rather than
counted as passes.
