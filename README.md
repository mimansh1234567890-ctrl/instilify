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
cp .env.example .env      # fill DATABASE_URL, REDIS_URL, JWT_SECRET
npx prisma generate
npm run db:push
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
npm test                                # 28 tests

cd server && npx tsc -p tsconfig.json --noEmit && npm run build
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

`lib/auth.tsx` mints sessions locally — the mobile app is not wired to `server/`
yet. To connect it, replace the bodies of `signIn` / `signUp`. Nothing else needs
to change: every screen reads from `useAuth()`.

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

## Not built yet

- Mobile app talks to `lib/` mocks, not `server/` — no client is wired up
- Google OAuth, password reset
- Payments: deposit, payout, transfer, invoices
- Push delivery, connected social accounts, 2FA

`app.json` declares Android `CAMERA` and `READ_EXTERNAL_STORAGE` plus the matching iOS
usage strings, but no screen uses the camera or photo library. Drop them before store
submission, or add the media features first — review flags permissions an app never uses.
