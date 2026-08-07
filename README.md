# Instilify

Creator-commerce app for brands and creators — campaigns, escrow payments, AI creator discovery and chat.
Built with Expo (SDK 57) + Expo Router + React Native 0.86.

## Run it

```bash
npm install
npm start          # then press i / a, or scan the QR code
npm run ios        # iOS simulator
npm run android    # Android emulator
npm run web        # browser
```

Before committing:

```bash
npm run typecheck   # tsc --noEmit
npm test            # jest-expo
```

## How it's put together

```
app/                      Expo Router file-based routes
  _layout.tsx             Providers, splash gate, auth redirect guard
  (tabs)/                 Home · Campaigns · Chat · Wallet · Profile
  onboarding.tsx          4-slide intro (shown once, persisted)
  login.tsx / register.tsx
  discover.tsx            Creator search + AI Smart Match ranking
  conversation.tsx        Message thread (reads ?id & ?name)
  campaign-new.tsx        Create-campaign form
  edit-profile.tsx        Edit name / handle / bio / role
  analytics.tsx           KPIs, revenue chart, platform mix (7d / 30d / 12mo)
  notifications.tsx       Filterable feed with read state
  modal.tsx               Generic themed detail sheet
constants/
  theme.ts                Palette, gradients, alpha() helper — single source of colour truth
  mockData.ts             Demo creators, campaigns, conversations, threads
lib/
  auth.tsx                AuthProvider: session, onboarding flag, sign in/up/out
  campaigns.tsx           CampaignsProvider: campaign list + addCampaign
  chat.tsx                ChatProvider: threads, send, unread counts
  notifications.tsx       NotificationsProvider: feed + read state
  storage.ts              SecureStore on native, localStorage on web
  usePersistedState.ts    useState backed by storage, scoped per account
```

### State and persistence

Chat, campaigns and notifications each live in one provider mounted in
`app/_layout.tsx`. That is deliberate: when each screen held its own copy, sent
messages vanished on back-navigation, the chat list preview never moved, and the
tab badge never cleared.

`usePersistedState` writes each provider's state to device storage under a key
scoped to the signed-in account (`instilify.campaigns.<account>`), so two people
sharing a device never see each other's data. Writes are gated on which key has
finished hydrating — otherwise the seed value would overwrite stored data on
launch, and the previous account's data would be written under the new
account's key on switch.

Stored chat threads are capped at 50 messages each; the native backing store is
the keychain, which is not meant for bulk data. Swap `lib/storage.ts` for a real
database when the backend lands.

### Auth

`lib/auth.tsx` mints a session locally — there is no backend yet. Sessions persist through
`expo-secure-store` (native) or `localStorage` (web) so a restart keeps you signed in.

To connect a real API, replace the bodies of `signIn` / `signUp` in `lib/auth.tsx`. Nothing
else in the app needs to change — every screen reads from `useAuth()`.

The redirect guard lives in `app/_layout.tsx`:

- no session + onboarding not seen → `/onboarding`
- no session + onboarding seen → `/login`
- signed in but sitting on a public route → `/(tabs)`

### Styling

Import colours from `constants/theme.ts`, not hex literals:

```ts
import { alpha, gradients, palette } from '@/constants/theme';

backgroundColor: palette.surface
borderColor: alpha(palette.primary, 0.25)
<LinearGradient colors={gradients.primary} />
```

`gradients.*` are tuples so they satisfy `LinearGradient`'s `readonly [color, color, ...]` prop type.
The app is dark-only by design — there is no light theme to switch to.

## Still to build

These are wired to an explanatory sheet rather than left as dead buttons:

- Google OAuth on login/register, and password reset
- Payments: deposit, payout, transfer, invoices (Wallet)
- Push delivery, connected social accounts, 2FA (Profile)
- Advanced campaign filters (budget range, deadline, creator tier)
- Chat attachments and video calls
- Profile photo upload

All data still seeds from `constants/mockData.ts` — there is no server, so nothing
syncs between devices and no one else ever receives your messages.

## Builds

`eas.json` has development / preview / production profiles. Before the first build:

```bash
npx eas init      # writes extra.eas.projectId into app.json
npx eas build --profile preview --platform android
```

`eas submit` prompts for store credentials interactively; add a `submit` block to `eas.json`
once you have an Apple Team ID and a Play service-account key.

**Note:** `app.json` declares `CAMERA` and `READ_EXTERNAL_STORAGE` on Android plus the matching
iOS usage strings, but no screen uses the camera or photo library yet. Drop them from `app.json`
before shipping to the stores, or add the media features first — store review flags permissions
an app never exercises.
