# Early drafts

The first five screen sketches, written 7 Aug 2026 before the Expo project
existed. They are plain `.tsx` files with no router, no navigation and no
shared theme — everything is inline.

They are **superseded**. The shipping versions live in `app/(tabs)/`:

| Draft | Now |
|---|---|
| `HomeScreen.tsx` | `app/(tabs)/index.tsx` |
| `CampaignsScreen.tsx` | `app/(tabs)/campaigns.tsx` |
| `ChatScreen.tsx` | `app/(tabs)/chat.tsx` |
| `WalletScreen.tsx` | `app/(tabs)/wallet.tsx` |
| `ProfileScreen.tsx` | `app/(tabs)/profile.tsx` |

Kept for reference only — nothing imports them, and they are excluded from
the app's TypeScript build. Safe to delete once you no longer want the history.
