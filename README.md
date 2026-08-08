# Instilify

Creator-commerce platform — brands run campaigns, creators get paid through escrow.
Three projects in one repo.

| | Stack | Runs on |
|---|---|---|
| **Mobile app** (repo root) | Expo SDK 57 · Expo Router · React Native 0.86 | iOS · Android · web |
| **`server/`** | NestJS · Prisma · PostgreSQL · Redis | `:3000` |
| **`web/`** | Next.js · Tailwind · Framer Motion — marketing site only | `:3001` |

---

## Getting started

Each project installs separately — there is no workspace linking yet.

```bash
# Mobile app
npm install
npm start                 # then press i / a, or scan the QR

# API server
cd server
npm install
cp .env.example .env      # fill JWT_SECRET; the DB URLs already match compose
docker compose up -d      # Postgres on 5433, Redis on 6380
npx prisma generate
npx prisma migrate deploy # schema comes from prisma/migrations, not db:push
npm run db:seed
npm run dev

# Web client
cd web
npm install
npm run dev
```

## Checks

All three are green. Run them before pushing — CI runs the same three jobs.

```bash
npm run typecheck                       # mobile app
npm test                                # 40 tests

cd server && npm run typecheck && npm test && npm run build
cd web    && npx tsc -p tsconfig.json --noEmit && npm run build
```

The mobile app's `tsconfig.json` **excludes `server/` and `web/`**. They have their own
configs — NestJS needs decorator support that the Expo config does not enable, and
type-checking them with the wrong compiler options produced ~300 phantom errors.

---

## Mobile app

```
app/                    84 routes (Expo Router, file-based)
  _layout.tsx           Providers, splash gate, auth redirect guard
  (tabs)/               Home · Campaigns · Chat · Wallet · Profile
components/             Shared UI — import from '@/components'
constants/
  theme.ts              Palette, gradients, radius, spacing, alpha()
  mockData.ts           Demo seed data
lib/
  auth.tsx              Session, onboarding flag, sign in/up/out
  campaigns.tsx         Campaign list + addCampaign
  chat.tsx              Threads, send, unread counts
  notifications.tsx     Feed + read state
  storage.ts            SecureStore on native, localStorage on web
  usePersistedState.ts  useState backed by storage, scoped per account
```

### State and persistence

Chat, campaigns and notifications each live in one provider mounted in
`app/_layout.tsx`. That is deliberate: when each screen held its own copy, sent
messages vanished on back-navigation, the chat list preview never moved, and the
tab badge never cleared.

`usePersistedState` writes each provider's state to device storage under a key
scoped to the signed-in account (`instilify.campaigns.<account>`), so two people
sharing a device never see each other's data. Writes are gated on *which* key has
finished hydrating — otherwise the seed value would overwrite stored data on
launch, and the previous account's data would be written under the new account's
key on switch.

Stored chat threads are capped at 50 messages each; the native backing store is
the keychain, which is not meant for bulk data.

### Auth

`lib/auth.tsx` talks to `server/`'s `/auth` endpoints and keeps tokens in
`lib/api.ts`, which refreshes them on a 401 — once per burst, not once per
request.

The redirect guard in `app/_layout.tsx`:

- no session, onboarding unseen → `/onboarding`
- no session, onboarding seen → `/login`
- signed in, profile incomplete → `/profile-setup`
- signed in on a public route → `/(tabs)`

### Styling

Import from `constants/theme.ts` rather than writing hex or raw numbers:

```ts
import { alpha, gradients, palette, radius, spacing } from '@/constants/theme';

backgroundColor: palette.surface
borderRadius: radius.lg
padding: spacing.lg
borderColor: alpha(palette.primary, 0.25)
```

`gradients.*` are tuples, so they satisfy `LinearGradient`'s `readonly [color, color, ...]`.
The app is dark-only by design — there is no light theme.

There is a published design system covering every token and component, including
the places where the code still diverges from it.

---

## The website is not a second app

`web/` is the marketing site — one static route that explains Instilify and
points at the app stores. It has no auth, no dashboard and no API client.

It briefly had all three: login and register pages, a dashboard with hardcoded
figures, a sidebar mirroring the mobile tabs, and a second API client with 10
methods against the mobile client's 41 — already diverging. That is a second
front end to keep in sync forever, for a product that ships on iOS and Android.
Removed.

Store links live in `web/src/lib/site.ts`. Flip `PUBLISHED` to true once the
apps are live; until then the store buttons say "coming soon" rather than
pretending to be downloads that go nowhere.

## Database

Schema changes go through migrations — `prisma/migrations/` is the source of
truth. Use `prisma migrate dev --name <what-changed>` locally and
`prisma migrate deploy` everywhere else. Do not use `db:push`: it mutates the
schema with no history and no way back.

Postgres is on **5433** and Redis on **6380**, not their defaults. A stray host Postgres commonly
owns 5432 and wins the `localhost` binding, so `docker compose up` would appear
to work while every query silently went to a different database — which is
exactly what happened here, and cost an hour of confusion. The non-default port
makes the container the only thing `DATABASE_URL` can reach. Redis had the
same problem and it went unnoticed until a health check reported a stopped
container as healthy — it was reading a host `redis-server` nobody knew was
there.

## Health

`/api/health/live` answers whether the process is up and checks nothing else;
`/api/health/ready` checks Postgres and Redis and returns 503 when either is
down. They are separate because failing liveness restarts the container, which
does not help when the problem is the database — it makes the outage worse.

## Secrets

`server/.env` holds `DATABASE_URL`, `JWT_SECRET` and `REDIS_URL`. It is gitignored —
`server/.env.example` is the tracked template and lists every key.

Do not loosen the `.env` rules in `.gitignore`. The previous pattern (`.env*.local`)
did not match `server/.env`, which meant real credentials were one `git add -A` away
from entering history permanently.

## Backup

A bare mirror lives outside this working directory:

```bash
git push backup main                                    # push to it
git clone ~/Projects/instilify-backup.git instilify     # restore from it
```

This directory sits under another tool's scratch folder, so the mirror is the only
thing standing between a scratch cleanup and losing the work. Add a GitHub remote
when convenient:

```bash
gh auth login
gh repo create instilify --private --source=. --remote=origin --push
```

---

## Two sides, enforced

Brands run campaigns; creators apply to them. `RolesGuard` enforces it server-side
— BRAND for campaign create/update, milestones, application decisions, escrow fund
and release; CREATOR for applying and payouts. Admins pass every check.

The app asks `lib/useRole` for the capability rather than re-deriving the rule, so
a creator is shown "Find Work" where a brand is shown "New Campaign". A button that
is guaranteed to return 403 is worse than no button.

## Money

Everything is INR, formatted through `lib/money.ts` with lakh and crore units.
Do not reintroduce `$` or `toLocaleString('en-US')` — 118000 reads as ₹1,18,000
here, not 118,000.

Amounts crossing the API are numbers. `parseMoney` exists so display strings never
reach an endpoint; `"₹1,18,000"` would otherwise arrive as `NaN`.

## Still to build

- **The backend has never been run.** Everything type-checks and the mappers are
  written against the Prisma schema, but no real request has been made. Start there:
  `cd server && npm run db:push && npm run db:seed && npm run dev`.
- ~80 secondary screens still render seed data. The core — campaigns, chat,
  discover, wallet, notifications, analytics — reads from the API.
- Google OAuth: `/auth/google` and `api.googleAuth()` both exist; it needs
  `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `server/.env`.
- Deposits, invoices and transfers. Payout and escrow release are wired.
- Controls calling `notReady()` answer the tap but their feature does not exist yet.
