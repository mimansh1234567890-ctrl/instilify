# Accessibility certification

**ACCESSIBILITY: PARTIAL**

Measured in a real browser against the running app at `4e689eb`. Nothing below
is inferred from reading source. Every number is reproducible:

```bash
node scripts/a11y/certify.mjs creator@demo.instilify.test demopassword123 \
  $(node scripts/a11y/routes.mjs | tr '\n' ' ')
```

That writes `scripts/a11y/certify.json`; the counts here are sums over it.
`scripts/a11y/README.md` describes what each measurement does and what it
cannot see.

## Coverage

| | |
| --- | --- |
| Routes audited | **109 of 109** |
| Interactive controls | 812 |
| Keyboard tab stops walked | 821 |
| Form inputs | 64 |
| Headings found | 188 |

Route list comes from `scripts/a11y/routes.mjs`, which enumerates `app/` — so
it cannot drift from what the app actually serves. No route is excluded.

## Results

| Check | Requirement | Result |
| --- | --- | --- |
| Focus ring present | WCAG 2.4.7 | **0 failures** |
| Focus ring contrast | WCAG 1.4.11, 3:1 | **0 below** |
| Ring not shown on mouse alone | — | **0 routes** |
| Keyboard traps | WCAG 2.1.2 | **0** |
| Unnamed interactive controls | WCAG 4.1.2 | **0** |
| Accessible name is an icon glyph | WCAG 4.1.2 | **0** |
| Unlabelled form inputs | WCAG 3.3.2 | **0 of 64** |
| Routes with no heading | WCAG 1.3.1 | **1** |
| Target size | WCAG 2.5.8 | **0 failures** |
| Live region present | WCAG 4.1.3 | 109 of 109 routes |

### Target size, in full

222 controls sit under the 44×44 platform guideline. That is not the
conformance bar. WCAG 2.5.8 asks 24×24 and carries two exceptions, both of
which the audit implements rather than assumes:

- 23 controls are under 24×24.
- 16 are text inline in a sentence, whose size is set by the
  surrounding line-height — the *inline* exception.
- 23 have no other target within a 24px circle centred on them — the
  *spacing* exception.
- **0 genuinely fail.**

The 44×44 guideline remains worth closing on the smaller controls; it is a
quality gap, not a conformance one, and it is recorded as such rather than
counted as a failure.

## What was wrong, and what fixed it

**No focus indicator of its own.** All 812 focusable controls fell
back to Chrome's default `outline: auto 1px rgb(0, 95, 204)`, which measures
3.16:1 on the app's ground, 2.97 / 2.84 / 2.63:1 on its three surfaces and
2.11:1 on a filled primary button — under the 3:1 a focus indicator needs
everywhere but the darkest ground, and worst where the primary action is. One
rule in `app/+html.tsx` now draws a 2px `#EDE7E3` ring at a 2px offset. The
offset is load-bearing: no colour clears 3:1 against both `#14100E` and
`#F2762E`, so the ring is placed outside the control, where on an orange
button it lands on the dark surface behind rather than on the fill.

**A methodology error, corrected.** An earlier pass reported 770 controls with
no focus ring. That was wrong. It focused elements with `el.focus()`, which
does not put Chrome into `:focus-visible`. The true count was zero and the real
defect was the different, subtler one above — which believing the wrong number
would have buried. Every focus measurement now comes from dispatched Tab keys.

**Headings.** 98 of 108 routes offered a screen reader nothing to navigate by.
The titles existed as `<Text>`. `ScreenTitle` carries only the semantics and
the style each screen already applied — 69 screens build their own header row,
and replacing those with the shared `ScreenHeader` would have rewritten layouts
that work. Twenty-one screens draw no title at all (the five tabs, sign-in,
onboarding, a conversation); those carry a visually-hidden heading, which is
the honest option exactly there: the name is already on screen, in the tab bar,
just not in a form that carries.

**Names.** 114 tab stops announced nothing. Mapping each glyph back through the
Ionicons codepoint table named them — `arrow-back` on 35 routes, then search,
add, close, download, share, ellipsis and two dozen more. 127 controls were
labelled from what they *do*, not from their icon: the ellipsis on
`/contract-detail` downloads a PDF and says so, while the one on
`/campaign-detail` opens a menu and says that instead.

**Switches.** Both switches on `/settings` announced as "switch, off" — their
words were in a sibling `<Text>`. `Toggle` takes a label and every call site
passes one.

**Waits.** `react-native-web` renders `ActivityIndicator` as an `<svg>` with no
role and no text. On `/creator-score`, while its request was in flight, the page
offered zero controls, zero headings and no announcement. 40 screen-level
spinners became a live region. Spinners *inside* buttons were deliberately left
alone: that button keeps its own name and busy state, and a second live region
beside it is noise.

**Off-screen screens stayed in the tab order.** expo-router keeps a screen
mounted after you navigate away; on web it collapses to zero pixels and stays
in the document, controls and all — 27 zero-sized focusable elements on
`/contacts`, `/milestones` and `/tags-segments`. React Navigation marks those
containers with nothing, so `lib/inertOffscreen.ts` finds them by the one thing
that is true of them and marks them `inert`.

## Contrast

Measured at the tokens rather than the screens, because every colour in the app
comes from `constants/theme.ts` — so one check covers all 109 routes and
keeps covering them. `constants/__tests__/contrast.test.ts`.

| Token class | Requirement | Result |
| --- | --- | --- |
| Body text, labels, placeholders | 4.5:1 | passes on all four grounds |
| Icons and status colours | 3:1 | passes on all four grounds |
| Label on a filled primary button | 4.5:1 | dark ink, 6.67:1 |
| `textDisabled` | exempt | 1.52:1, allowlisted to two disabled controls |

`textFaint` shipped at 3.45–4.14:1 and `textGhost` at 2.15–2.59:1 across 299
call sites, 111 of them input placeholders. Raising both to AA put them within
0.42 of `textDim`, which is not a step anyone can see — so they resolve to
`textDim` rather than pretending to be distinct. A ground this dark affords
three legible steps of warm grey, not six. Hierarchy below `textMuted` now has
to come from size and weight, which is a decision worth making deliberately
rather than inheriting from two colours nobody could read.

## Regression tests

| Test | What it fails on |
| --- | --- |
| `components/__tests__/focusVisible.test.tsx` | the focus rule removed, weakened, keyed on `:focus`, or not injected |
| `components/__tests__/Toggle.test.tsx` | a switch used anywhere without a label |
| `components/__tests__/ScreenTitle.test.tsx` | a screen title back to a plain `<Text>` |
| `components/__tests__/Loading.test.tsx` | a bare `ActivityIndicator` where a screen is waiting |
| `constants/__tests__/contrast.test.ts` | any token dropping below its bar, on any ground |

Each was proved by removing the implementation and watching it go red. The
focus rule: 6 of 13 assertions fail without it, 13 pass with it restored.

## Known gaps

**No screen reader was run.** The audit reads the DOM a screen reader reads, so
it can tell you whether there is anything to announce — not whether VoiceOver
or NVDA announces it *well*. Wording, verbosity and reading order under a real
screen reader are NOT VERIFIED.

**One browser.** Everything above is Chrome at a 390×844 viewport. No Firefox,
no Safari, no mobile Safari, no desktop width.

**Native is not covered.** These are web measurements. The iOS and Android
builds share the components and the `accessibilityRole` / `accessibilityLabel`
props, so most of the work carries — but nothing here measures them.

**The 44×44 guideline.** 222 controls sit under it while clearing 2.5.8.
Worth closing; not a conformance failure.

**One exclusion.** `#error-toast`, injected by `@expo/log-box`, which loads only
when the bundle is served with `dev=true`. It is not in a production build and
accounted for the last three focus-ring failures. It is the only exclusion in
the audit, and it is not a route exception — nothing in `app/` renders it.
