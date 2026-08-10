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
| `DATABASE_URL` | ✅ | ✅ | ✅ | must not contain `localhost` in production |
| `JWT_SECRET` | ✅ | ✅ | ✅ | ≥ 32 chars; rejected in production if it looks like a placeholder |
| `REDIS_URL` | – | ✅ | ✅ | defaults to `redis://localhost:6380` |
| `STRIPE_SECRET_KEY` | – | ✅ | ✅ | required in production |
| `STRIPE_WEBHOOK_SECRET` | – | ✅ | ✅ | required in production |
| `METRICS_TOKEN` | – | ✅ | ✅ | required in production; the endpoint fails closed without it |
| `CORS_ORIGIN` | – | ✅ | ✅ | must be explicit and non-localhost in production |
| `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` | – | ✅ | ✅ | without these, password reset generates an OTP that is never delivered |
| `SENTRY_DSN` | – | ○ | ○ | optional; errors go to the console without it |
| `TERMS_VERSION` / `PRIVACY_VERSION` | ○ | ○ | ○ | default to `2026-08-01`; bump to require re-consent |

✅ required · ○ optional · – not required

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
