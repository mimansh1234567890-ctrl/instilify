# `notReady` audit

**Date:** 15 August 2026 · **HEAD:** `f9bc22f`

## Method

Every `notReady(` call in `app/` was inventoried, then split by whether the
screen containing it is reachable at all. A call inside an already-gated screen
never reaches a user, so it is not a lie being told — it is dead text behind a
door that is already closed.

Each remaining feature was classified by **inspecting the chain**, not the
filename: does the screen call an API, does that route exist, does a service
back it, is there a table.

## Result

| | Before | After |
|---|---:|---:|
| `notReady` calls, total | 126 | 126 |
| …behind an existing gate | 34 | 102 |
| …**on a reachable screen** | **92** | **24** |
| Screens gated | 23 | 46 |

The middle row is the one that matters. 92 controls a user could tap and be
told "not ready" became 24.

## The finding that decided this phase

**25 reachable screens contained zero API calls.** Not a missing endpoint, not
a partial implementation — no network call anywhere in the file. Every number,
row and chart on them was a literal.

That is not an unfinished feature. It is a screen that tells a user something
untrue and offers a button that apologises for it.

## Classification

### A — already implemented, gate removed (2)

| Screen | Feature | Chain verified |
|---|---|---|
| `campaign-detail` | Creator profile | `creator-detail` is real: reputation, reviews, save, message — 6 API calls, all settled-deal data. A toast said "not ready" in front of a working screen. |
| `contracts` | Create | Routes to `contract-create`, which carries an honest gate explaining why drafting is not built — instead of a toast explaining nothing. |

### C — not implemented, now gated (23)

No API call, no backend, and in most cases no near path to one.

`contacts` · `contact-detail` · `tags-segments` · `follow-up-queue` ·
`outreach-templates` — CRM. Saved Creators is the part the marketplace needs.

`bio-link` · `content-scheduler` · `media-kit-editor` · `collab-finder` ·
`rate-card` · `calendar` · `portfolio` · `content-library` · `file-browser` —
adjacent products, not this one.

`subscription` · `payment-methods` — no paid plans exist; Instilify takes a
percentage of completed deals and nothing else.

`reports` — needs completed campaigns to report on.

`team` · `group-chat` — need organizations, which are not built.

`connect-socials` — needs social data the platform does not collect.

`ai-assistant` · `caption-generator` — **§11**: no model, no persistence, no
usage tracking, no rate limit, no cost control. A convincing mockup. Gated.

`documents` — upload exists server-side; this screen does not call it. Closest
to B of the group.

### D — engineering complete, externally blocked (unchanged)

Cashfree checkout · Google sign-in · push · Sentry · EAS build · hosting.
Listed with their exact blocker in `docs/OWNER_ACTIONS_REQUIRED.md`. **None is
marked verified.**

### E — remove (0)

Nothing was deleted. Every gated screen keeps its code; one file decides what
ships. Deleting them would destroy work to make a number look better, and the
number is not the goal.

## The 24 still reachable

Honest, small, and on screens that otherwise work:

| Screen | Controls | Why left |
|---|---|---|
| `help-center`, `support` | Message, Send, FAQ answers | The FAQ content is real. Only the contact buttons are unbuilt — gating the whole screen would remove working help. |
| `payouts` | Download, Refresh, Payout details | The list is real; these three are additions. |
| `contract-detail`, `invoice-detail`, `audit-logs`, `reports` | Download | PDF export is unbuilt everywhere. The receipt and agreement pages are the printable documents that exist. |
| `campaign-marketplace`, `search`, `activity-timeline` | Filters, Clear, Result | Filtering works server-side; these are extra affordances. |
| `campaign-detail` | More options | An overflow menu with nothing in it yet. |
| `creator-detail` | Send Proposal | **There is no invite flow.** Applications are creator-initiated; a brand cannot currently propose to a creator. Real gap, named. |
| `invoices` | Create | Invoicing is gated; this button is consistent with that. |
| `media-kit` | Send | Sharing exists on the public creator card. |

## Security note

**A UI gate is not a security boundary.** No gate removed here granted access
to anything — both A features navigate to screens whose own endpoints already
enforce authorization, and `creator-detail` reads only public profile data plus
endpoints that check the caller. No backend permission was changed in this
phase.

## Remaining engineering, honestly

- **Send Proposal / invite a creator** — a genuine missing flow in the deal loop
- PDF export — the two printable documents exist; a general export does not
- Support tickets — the screen exists, the backend does not
