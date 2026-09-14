# Instilify — UI/UX audit

**Date:** 14 September 2026 · **Branch:** `org-roles-and-reliability` · **Method:** source measurement across all 122 screens and 22 components, plus the repository's own guard tests.

Every number below was counted, not estimated. Where a commonly-asserted problem turned out not to exist, that is recorded too — an audit that only confirms the brief is not an audit.

---

## The one real structural gap: there is no type scale

`constants/theme.ts` exports eight things: `identity`, `onPaper`, `onInk`, `figure`, `palette`, `gradients`, `radius`, `spacing`.

There is **no typography token of any kind**. `figure` is a single `TextStyle` for numerals and nothing else. So every screen chooses its own `fontSize` from a literal, and across 122 screens that has produced **twenty distinct sizes**:

| px | uses | | px | uses |
|---:|---:|---|---:|---:|
| 12 | 297 | | 18 | 45 |
| 14 | 235 | | 17 | 35 |
| 13 | 233 | | 22 | 22 |
| 11 | 167 | | 24 | 16 |
| 15 | 167 | | 28 | 13 |
| 16 | 101 | | 8 | 8 |
| 20 | 80 | | 26, 19, 32 | 6 each |
| 10 | 80 | | 36 | 3 |
| 9 | 48 | | 21 | 3 |

**8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 26, 28, 32, 36.** Nine of those sit within 4px of each other in the body range, which is where hierarchy is supposed to come from and where the eye cannot tell them apart.

This is the difference between spacing and typography in this codebase, and it is instructive: `spacing` and `radius` **are** tokens, and adoption followed on its own —

| | token uses | raw literals | tokenised |
|---|---:|---:|---:|
| spacing | 2,524 | 729 | **78%** |
| radius | 670 | 202 | **77%** |
| typography | 0 | ~1,500 | **0%** |

Nobody was undisciplined about type. There was nothing to be disciplined with.

**This is the highest-leverage single change in the app, and it is mechanical** — define the scale, then migrate. It does not require inventing a visual language.

---

## The design system exists and is 13% rolled out

The ink/seal/turmeric/paper system is real, in code, and contrast-tested (`contrast.test.ts`, `inkOnPaper.test.ts`, `identity.test.ts`). `components/Sheet.tsx` owns the paper surface.

**Adoption: 16 of 122 screens.**

- `Sheet` imported by **16** screens
- `onPaper.*` used by **16**
- `palette.*` used by **122**

The gap is not "no system." It is a rollout in progress — and another session is actively continuing it (the most recent design commits land papered screens six at a time). **This audit should not race that work.**

---

## Loading, empty and error states

Measured only against the **119 screens that actually call the API** — a form with no list cannot have an empty state, and those were excluded by checking for `.map(` / `FlatList` / `SectionList` rather than by filename.

| Gap | Count | Screens |
|---|---:|---|
| No loading state | **20** | `(tabs)/profile` `(tabs)/wallet` `admin/announce` `ai-assistant` `analytics` `calendar` `campaign-marketplace` `campaign-new` `caption-generator` `contract-create` `contract-detail` `contracts` `creator-detail` `escrow` `invoice-create` `invoice-detail` `invoices` `privacy-settings` `settings` `withdraw` |
| Renders a list, no empty state | **19** | `(tabs)/profile` `ai-assistant` `analytics` `campaign-edit` `caption-generator` `collab-finder` `content-library` `content-review` `contract-create` `invoice-detail` `leave-review` `media-kit-editor` `notification-settings` `platform-breakdown` `profile-setup` `rate-card` `reports` `revenue-analytics` `shipping-addresses` |
| No error path | **10** | `(tabs)/index` `(tabs)/profile` `(tabs)/wallet` `admin/health` `admin/index` `admin/integrity` `admin/ledger` `contracts` `incoming` `my-codes` |

`(tabs)/profile` appears in all three, and `(tabs)/wallet` and `(tabs)/index` in two. **Three of the five primary tabs are the least state-complete screens in the app** — the ones every user opens first, and the ones a reviewer opens first.

The components already exist: `EmptyState.tsx`, `Loading.tsx`, `LoadingScreen.tsx`, `LoadFailed.tsx`. This is adoption, not construction.

---

## Raw colour

50 raw hex literals across 21 screens, 13 distinct. But most are **not** ours to tokenise:

| Hex | Uses | What it is |
|---|---:|---|
| `#E4405F` | 5 | Instagram brand |
| `#FF0000` | 4 | YouTube brand |
| `#1DA1F2` | 4 | Twitter brand |
| `#1877F2` | 3 | Facebook brand |
| `#0A66C2` | 3 | LinkedIn brand |
| `#69C9D0` | 2 | TikTok brand |

Another company's brand colour is correctly a literal — putting Instagram pink in our palette would imply it is ours to change. **21 of the 50 are legitimate.**

The remaining **~28 are real**: `#fff` (18), `#000` / `#000000` (6), plus `#3A2419`, `#C0C0C0`, `#FFD700`. Small, and worth closing when the affected screens are touched anyway.

---

## Border radius

77% tokenised. The raw tail is wide — 1, 2, 3, 4, 5, 6, 10, 12, 14, 16, 18, 20, 22, 40, 200 — but the small end is mostly hairlines, dots and progress bars rather than cards, so the headline number overstates it. Worth folding into the type-scale migration rather than chased on its own.

---

## Three things the brief asserts that measurement contradicts

Recorded because acting on them would waste effort or destroy working code.

**1. "Inconsistent iconography — do not mix random icon libraries."**
**121 of 122 screens use exactly one library**, `@expo/vector-icons` → Ionicons. There is no second icon system. Nothing to fix.

**2. "22 currently unreachable screens" needing a keep/merge/hide/defer/delete decision.**
There are **21**, every one of them already carries a written reason, and `lib/__tests__/screenReach.test.ts` fails if the list grows or if a screen becomes unreachable without an entry. The triage the brief asks for has already been done and is enforced:

> `/ai-insights` — AI campaign insights; no decision on where this belongs
> `/audience` — audience demographics; overlaps the creator profile, unplaced
> `/campaign-analytics` — per-campaign analytics; campaign detail has its own summary

…and eighteen more.

**3. "Random padding, random margins, inconsistent gaps."**
Spacing is **78% tokenised** and radius **77%**. There is a tail, not an absence of rhythm.

---

## What this audit does not do

The brief's §05 asks to "think from zero" and not preserve the current visual language "merely because it already exists."

That instruction, followed literally, would delete a design system that is **already in code, already contrast-tested, already migrated across 16 screens, and still being rolled out by another session this week**. The seal mark question is recorded as closed in `docs/DESIGN_SYSTEM.md` with six reasons. Reopening it from zero is not a refactor; it is discarding work.

So no new visual language is proposed here.

On **10 September 2026** the owner said plainly that design is going to someone else and that this agent should work on the server. This audit is measurement, which is the part that transfers to whoever does the design. **The recommendation is that it be handed to them rather than executed here.**

---

## If the work is done, this is the order

Ranked by leverage per unit of risk. The first two are mechanical and need no design decisions at all.

1. **Define the type scale** in `constants/theme.ts` and migrate. Twenty sizes → a scale. No visual invention required: the sizes already in use cluster, and the scale can be drawn from them. A guard test in the shape of the existing `inkOnPaper.test.ts` keeps literals out afterwards.
2. **Close the state gaps** on the three primary tabs first — `(tabs)/profile`, `(tabs)/wallet`, `(tabs)/index` — using the four components that already exist.
3. **Continue the paper rollout**, coordinating with the session already doing it. 16 of 122.
4. **The ~28 non-brand hex literals**, folded into whichever screens steps 1–3 already touch.

Everything above §41 of the brief — navigation architecture, screen consolidation, new component inventory, role-specific dashboards — is design work, and is the part that should go to the designer with this document attached.
