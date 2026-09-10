# Instilify — design system rules

**Written:** 4 September 2026. This is the file any tool or person designing for
Instilify follows — Figma, an editor agent, or a human opening a blank artboard.
It is descriptive where the codebase already decided something, and prescriptive
only where the codebase contradicted itself.

---





## The repaint: warm ink and a red seal became deep green and a mint

On 10 September 2026 the whole product moved palette. The structure did not
move at all — `Sheet`, `Rule`, `figure`, the record-prints-on-paper rule, the
paper/ink split, state-as-weight — every one of those is architecture, and none
of it knows what colour anything is. **Sixteen papered screens changed by
editing four constants**, which is the entire argument for having tokens.

| | was | is |
|---|---|---|
| ground | `#14100E` warm near-black | **`#0E1A14`** deep green |
| raised | `#221B17` | **`#1B2E24`** |
| paper | `#F2EAE0` cream | **`#EDF3EF`** cool |
| the mark | `#E0402F` seal red | **`#158A5C`** |
| accent | `#F2762E` orange | **`#A8E6C0`** mint |

Four of those were **solved for, not chosen by eye**, because `contrast.test.ts`
refuses anything that misses its bar on any ground it can land on.

**The mark was the hard one.** The seal appears on paper *and* on ink, so it has
to clear 3:1 against both. The obvious choice — the mint everything else uses —
measures **1.27:1 on paper**: invisible. Walking the green axis, `#158A5C` is
the most balanced value clearing both (4.10:1 on ink, 3.87:1 on paper), and
`surfaceHigh` was darkened to `#1E3026` so it still clears 3:1 there too.

**Paper went cool.** Cream on a green ground reads as a page borrowed from a
different product. `#EDF3EF` belongs to the green while still being paper.

**The primary is light now, so its label is dark.** White on `#A8E6C0` is
1.42:1 — nothing. The ground on it is 12.86:1. That was true of the orange too
for a different reason, and the conclusion is unchanged: a filled primary
control takes dark ink on a light fill.

### What the tests caught

All 81 contrast assertions passed on the first run, which is what they were for.
Two others failed, and both were right to:

- **`brand identity › matches the mark the icon and splash are drawn in`** —
  the palette had moved and the six PNGs in `assets/images` were still red.
  `scripts/render-icon.py` now **reads the values out of `theme.ts`** instead of
  repeating them, so the assets cannot fall behind again. The assertion stays,
  because a script can be edited too.
- **`the seal › is not merely a red`** asserted `r > g > b`. What it was
  protecting is still worth having — that nobody points the seal at `danger` or
  at the button mint — so it now pins that identity rather than a hue.


## One value per role

Adding `identity` beside the existing `palette` quietly created a second set of
colours for jobs that already had one. Measured in CIE ΔE, across the two sets:

| pair | ΔE | verdict |
|---|---|---|
| `identity.seal` #E0402F / `palette.brandStrong` #E0402F | **0.00** | the same six characters, typed twice |
| `identity.ink` #12100F / `palette.bg` #14100E | 1.003 contrast | invisible |
| `identity.inkRaised` #1B1715 / `palette.surfaceRaised` #221B17 | 1.048 contrast | invisible |
| `identity.paper` #F2EAE0 / `palette.text` #EDE7E3 | 3.34 | below anyone's threshold |
| `identity.turmeric` #E9A13B / `palette.amber` #FFB347 | 7.30 | **different roles — kept apart** |

Nobody could ever have seen the differences. What they would have seen,
eventually, is the **drift** — someone warms one ground and misses the other,
and the paper screens start sitting on a different black from everything else.

So there is now one constant per ground (`GROUND`, `GROUND_RAISED`, `SEAL`,
`PAPER`) at the top of `constants/theme.ts`, and both sets read from it.

Which value survived was decided twice, differently, and on purpose:

- **The grounds:** the app's own won. 140 files reach for `palette.bg` and three
  for `identity.ink`; making three follow a hundred and forty is the safe
  direction. The docs and artboards say #12100F and are describing #14100E to
  within two parts in 255.
- **Text on ink:** the design's won. Text on ink being *exactly* the colour of
  paper is not a coincidence to tidy away — it is this system's central
  relationship, inverted. 147 files shifted by ΔE 3.34.

`turmeric` and `amber` stay separate because they are not the same job: amber is
a general warning across seventy-nine files, turmeric is reserved.

`constants/__tests__/identity.test.ts` asserts each merge, so a future edit that
re-splits one fails rather than drifting.

## Turmeric is now spent

It was declared, documented as reserved for "the one thing on a screen that
costs money if missed" — and used by **nothing**. A reserved colour nobody
spends is not a reservation; it is dead weight, and the next person deletes it
or gives it to a chart.

It now marks one thing: the payout-account warning on the financial centre. A
creator with a balance and nowhere to send it genuinely cannot be paid, and that
line was previously in the same general-purpose amber as everything else. The
test fails if the usage disappears.


## Which screens print

The rule is *a record prints; chrome stays on ink* — and "record" means a thing
that **happened**, not a thing that shows money. Sixteen screens print:

| screen | what prints |
|---|---|
| `(tabs)/wallet` | the statement |
| `escrow` | each deal |
| `invoice-detail` · `contract-detail` | the whole document, as **one sheet** |
| `invoices` · `contracts` | each document in the list |
| `payouts` | each payout |
| `resolution` | what happened / what was agreed / why |
| `financial-centre` | each section's rows |
| `milestones` · `milestone` | each milestone, and the one being read |
| `disputes` | each dispute and how it settled |
| `commissions-owed` | what an agency owes each creator |
| `agency-billing` | each invoice in and out |
| `rate-card` | the price list, as **one sheet** |
| `proof` | each issued earnings proof |

Roughly twenty other screens show money and correctly stay on ink: `discover`,
`campaign-marketplace`, `crm`, `pipeline`, `deal-tracker`, `analytics`,
`agency-dashboard`, `negotiate`, `incoming`, `saved-creators` and their kin.
None of them is a record — they are the app talking. Papering them would break
the rule, not complete it. `creator-wrapped` stays on ink too: it is a
full-bleed story format, a presentation rather than a document.

## One document, one sheet

Three screens arrived as a stack of cards where a single document belonged, and
the correction is the same each time:

- **`invoice-detail`** was header, line items, totals, notes. Nobody has
  received an invoice where the total sat on a different piece of paper from
  the line items it adds up.
- **`contract-detail`** was overview, agreement, acceptance, history. An
  agreement whose terms sit on different paper from the names of the people
  bound by them is not a document, it is a filing error.
- **`rate-card`** gave every priced format its own bordered box, which turns a
  creator's price list into a stack of unrelated offers. It is one card — the
  name says so — and a brand reads it down the right-hand column.

Rules do the dividing now, which is what rules are for and what the card gaps
were badly imitating.

## Stamps

Four documents carry one, and only where a document is **settled** — a state
that is finished, not a step in a flow:

| screen | stamp | when |
|---|---|---|
| `invoice-detail` | PAID / OVERDUE | never on Draft or Sent — a document still being written has nothing to certify |
| `contract-detail` | EXECUTED | only when **both** parties have accepted |
| `proof` | WITHDRAWN | a voided document is still a document |

`proof`'s is the one worth explaining. A withdrawn proof used to become a
dashed, transparent outline — the visual language of something not yet real, a
placeholder, a drop zone. But it *was* real: it was issued, it was shared, and
the link a brand holds still resolves and still answers. Erasing it tells the
creator it never existed; stamping it tells them what happened.

## State on paper: weight, not tint

The ink status hues cannot come along. `palette.amber` and `palette.mint` were
picked to glow against `#12100F` and go muddy on `#F2EAE0`. More to the point,
colour is usually the wrong carrier: these lists are scanned for one question,
and that question is about **weight**.

So each papered screen keeps a small `paperStatus` map next to its ink one, and
each spends the seal exactly once:

| screen | seal goes to | because |
|---|---|---|
| `escrow` | `DISPUTED` | money merely held is the product working, not an alarm |
| `payouts` | `failed` | the one row a creator opens this screen to find |
| `milestones` | `REVISION_REQUESTED` | the only state that means something came back |
| `invoices` | `OVERDUE` | the same kind of fact, on a document |
| `invoice-detail` | the `PAID` / `OVERDUE` stamp | a settled document, certified across the page |
| `financial-centre` | a frozen or disputed row | it is the exception in a list of ordinary ones |

Colouring every held escrow amber every day is exactly how a brand is trained to
ignore the one row that mattered.

## `faint` is `secondary`, and that is on purpose

`onPaper.faint` shipped at 0.42, then 0.48 — 2.72:1 and 3.24:1 on paper.
`onInk.faint` shipped at 0.42, 3.64:1 on the ground and lower on a raised
surface. Neither reaches the 4.5:1 AA needs for body text, and **every one of
their call sites is body text**: measured across the papered screens they carry
type at 8.5px to 13px, none of which is WCAG "large".

Raising them to AA puts them within 0.3 of `secondary`, which is not a step
anyone can see. So they resolve to `secondary` rather than pretending to be a
third level. The names stay, because the call sites are expressing intent —
*this is the quiet one* — and the hierarchy comes from size and weight, which
those sites already carry.

This is not a new decision. `palette.textFaint` and `palette.textGhost` reached
exactly the same conclusion on exactly the same ground, for exactly the same
reason, and the note in `constants/theme.ts` explaining it was already there
when the paper system arrived. The paper system had quietly reintroduced a
problem this app had already solved.

## Alpha tokens do not travel for free

`onInk` is rgba on purpose: one ink at several strengths, which is how real ink
behaves and why the set stays coherent. It also means the token's stated colour
is **not** the colour anyone sees, and that the same token measures differently
on each ink surface — 60% paper is 6.22:1 on `bg` and 5.68:1 on `surfaceHigh`.

So `contrast.test.ts` composites before measuring, and checks every `onInk`
token against all four ink grounds rather than only the darkest. Reading the
literal would have missed the raised surfaces entirely and flattered the whole
set.

## Three test files, three different jobs

| file | asks |
|---|---|
| `constants/__tests__/contrast.test.ts` | is every token **readable**, on every ground it lands on — palette and paper alike. One contrast policy, one file. |
| `app/__tests__/inkOnPaper.test.ts` | do the screens actually **use** the right set. A source scan, because the bug is a choice of token: visible in source, invisible in a snapshot. |
| `constants/__tests__/identity.test.ts` | is it still **one system** — merged constants still merged, seal still a wax red not a signal red, a reserved colour still spent, figures still on the mono face. |

None of the three catches what the others catch, and every drift they guard
against is silent in a running app.

`inkOnPaper` found one on its first run — `escrow`'s "End deal" button, filled
with `alpha(palette.textFaint, 0.1)`. That grey is tuned for the dark ground; at
10% on cream the button had all but disappeared. It carries exactly one
exclusion, named with its reason: colours passed to `showSheet(...)`, whose
bottom sheet slides over the whole screen on ink, not over the paper.

## The primitives, in code

Three things now exist so a screen never has to re-derive the system by hand.

### `Sheet` — `components/Sheet.tsx`

A record, rendered as paper. It owns the surface: the cream ground, the second
ply showing 5px below the bottom edge, and — for the one record being read —
the lift off the ink. A screen that wraps a record in `<Sheet>` and then also
draws its own border is a card wearing paper; drop the border.

```tsx
<Sheet>              {/* a record in a list */}
<Sheet lifted>       {/* the record being read */}
<Sheet flat>         {/* stacked tightly; ply would collide */}
```

`Rule` ships beside it: a hairline that runs the full width of the paper rather
than boxing something in. `strong` separates sections, plain separates rows,
and nothing uses both on the same edge.

### `figure` — `constants/theme.ts`

The type every number wears: SpaceMono with `tabular-nums`. Spread it onto the
Text style, don't nest it — `style={[s.amount, figure]}`.

Two things it buys. Columns of money line up, so the right edge of a statement
can be compared down the page instead of read line by line. And a number in the
ledger face reads as an entry rather than a claim, which is the distinction the
whole design exists to make visible.

Worth knowing: `app/_layout.tsx` has always loaded SpaceMono on every cold
start, and until this token nothing in the app referenced it. The bundle was
already paying for the face.

## The contrast floors are tested, not eyeballed

`constants/__tests__/identity.test.ts` computes real WCAG ratios on the
COMPOSITE colour — the `onPaper` / `onInk` tones are deliberately translucent,
so reading them as solid would flatter every one of them.

| tone | floor | why |
|---|---|---|
| `primary`, `secondary` | 4.5:1 | body text |
| `faint` | 3:1 | labels and timestamps, never load-bearing alone |
| `rule` | under 3:1 | above that it stops being a rule and becomes a border |
| `seal` | 3:1 on **both** grounds | it is the one mark that appears on paper and on ink |

Writing those tests immediately caught two tones I had set by eye: `onPaper.faint`
was 2.72:1 and `onInk.faint` was 2.96:1. Both were raised (0.42 → 0.48 and
0.36 → 0.42) rather than the floors being lowered.

The failure this guards against is silent. Someone builds a paper screen,
reaches for `palette.textDim` out of habit because that is what every other
screen imports, and ships grey-on-cream at 1.9:1. Nothing crashes, nothing goes
red, and the screens about money quietly stop being readable.


## 0. The idea the brand already had

`web/src/app/globals.css` names its colours `--ink`, `--seal`, `--turmeric` and
`--paper`. The app icon (`web/src/app/icon.svg`, `assets/images/icon.png`) is a
**seal**: a red disc ringed by sixteen dots with an inner ring.

Those names are the whole design language and they were written before any of
this document. Instilify holds money in the middle of a deal between two people
who have not met. What it makes is **a document, sealed.**

Every rule below follows from that.

---

## 1. Colour

### The palette — the only colours

    --ink          #12100F   ground; a warm near-black
    --ink-raised   #1B1715   a plane lifted off the ground
    --paper        #F2EAE0   ACTUAL PAPER: a surface, not a text colour
    --seal         #E0402F   the seal red; structure, not accent
    --seal-deep    #B8452E   the seal, one step down
    --turmeric     #E9A13B   the second accent

Derived values that are allowed, and no others:

    ink on paper        #12100F at 100% / 62% / 42%   primary / secondary / faint
    paper on ink        #F2EAE0 at 100% / 55% / 34%
    rule on paper       rgba(18,16,15,0.14)  ·  hairline rgba(18,16,15,0.08)
    rule on ink         rgba(242,234,224,0.13)

### The one unresolved thing, stated plainly

`constants/theme.ts` (the Expo app) renders `primary: #F2762E` — an orange —
across roughly 3,600 call sites, while the identity above is built on
`--seal #E0402F`. That file says so itself in a comment: the brand and what the
app is painted in "are not the same thing yet."

**New design uses the identity palette.** Repainting 3,600 existing references
is a separate decision with its own review, and nothing here forces it.

### How colour is used

- **A surface is ink or it is paper.** Never a mid-grey card between the two.
- **Seal is structural.** A block of it with paper type on top, not a 12%-opacity
  tint behind faint text. If a state needs emphasis, give it a real block or give
  it a rule and a label.
- **Turmeric is for the one thing on a screen that would cost the user money if
  they missed it** — a missing PAN, a change the brand asked for. Never chrome.
- Colour never carries meaning alone. Money in and money out are separated by a
  `+` / `−` glyph as well as by tone.

---

## 2. Paper and ink — the load-bearing rule

> **Anything that is a record renders on PAPER. Everything else is INK.**

Paper: a receipt, a statement, a brief, a contract, a tax certificate, a
settled score. Ink: navigation, feeds, chrome, composers, upload wells.

Paper carries a faint tooth so it reads as a material:

```css
background-image:
  repeating-linear-gradient(103deg, rgba(18,16,15,0.019) 0 2px, transparent 2px 5px),
  repeating-linear-gradient(7deg,  rgba(18,16,15,0.014) 0 3px, transparent 3px 7px);
```

Ink carries no texture.

---

## 2a. The mark is alive

The icon is not a logo sitting in a corner. Sixteen dots are a **serration** —
the milled edge of a struck coin — and the inner ring is an **eye**. Given a
pulse, it becomes the only character this product needs, and it is the product's
own mark rather than a mascot bolted on.

It appears on **every screen where money is**, bottom-right, at 34-40px, beside
one line of mono text saying what it is doing. Not decoration — a status light:

| Eyes | Means | Example line |
|---|---|---|
| Level, watching | nothing is held | `NOTHING SEALED YET` |
| **Down, on the money** | something is held | `₹36,750 HELD FOR YOU` |
| Split in two | it has been released | `₹5,640 RELEASED` |

    .w-breathe   4.2s ease-in-out infinite   scale 1 → 1.05
    .w-teeth     34s linear infinite         the serration turns
    .w-lid       6.4s                        blinks TWICE, then rests
    .w-pupil     11s ease-in-out infinite    the pupil drifts, never leaving the eye

Touch it and it looks up: the lid pauses open, the pupil centres, the whole mark
scales to 1.15. It is keyboard-focusable.

Everything here is deliberately slow. A mark that competes with a number on a
money screen has failed at its job.

**Where the character may do more:** onboarding (it explains itself, and its
eyes drop to the money on the step about escrow) and the moment a payment lands.
Nowhere else. A cartoon beside somebody checking whether their money is safe
reads as a company not taking it seriously.

## 3. The seal is earned

The stamped disc appears **only where something became irreversible**: money
released, work approved, an offer agreed, a return filed, a record settled.

- At most one per screen.
- Always rotated 6-9 degrees, like a stamp pressed by hand.
- Never on a pending, draft or in-review state. A seal on something reversible
  is a lie about what the product guarantees.
- Reuse the icon's own geometry: sixteen `r=2.6` dots on a 40-unit viewBox
  around an `r=17.4` disc, with an `r=13.6` inner ring at 55% paper.

---

## 4. Type

```html
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..900&family=Bricolage+Grotesque:opsz,wght@12..96,400..800&family=JetBrains+Mono:wght@400;500;700&display=swap">
```

| Face | Job | Fallback |
|---|---|---|
| **Archivo** | display and hero words only; width 118-125, weight 800-900, UPPERCASE, `letter-spacing:-0.025em` | `'Helvetica Neue', Arial, sans-serif` |
| **Bricolage Grotesque** | all UI text: labels, buttons, body, navigation | `system-ui, sans-serif` |
| **JetBrains Mono** | **every figure without exception** — money, dates, rates, counts, PAN fragments, reference ids | `ui-monospace, monospace` |

**Inter is not used**, and neither is a high-contrast serif. Inter was draft 01.
Instrument Serif was draft 02 — and serif on cream with a terracotta accent is
one of the most-generated looks on the internet. A seal is *struck* into a form,
so the display face is an official one. The palette is the product's and stays;
the faces were ours and changed.

Scale: display 44/52/68 · headline 28 · title 20 · body 15 · caption 12 ·
label 11 uppercase `letter-spacing:0.12em` weight 600. Money 26-68 in mono,
weight 700, `letter-spacing:-0.03em`.

The six-size discipline in `constants/type.ts` and its reasoning — sizes one
point apart are not a level anybody perceives — still applies.

---

## 5. Composition

- **No rounded cards.** Records are rectangles with square corners, edge to edge,
  separated by hairline rules. Radius above 4px belongs to the seal (a circle)
  and to pill controls only.
- **Rules, not borders.** Hairlines run the full width of the sheet.
- **Paper has weight.** Every sheet carries a second ply (`#E7DCCE`) five pixels
  behind it and drops a shadow onto the ink; the sheet being read lifts `3px`.
  The seal **debosses** into the sheet — light edge above, dark below — rather
  than sitting on top of it.
- **One dominant element per screen** — a number, a headline, or the seal.
  Everything else is visibly subordinate.
- **Asymmetry.** Do not centre by default. Let a figure run to the edge; let a
  label sit in the margin.
- **Flex and grid with `gap`**, never margin-spaced siblings — gap survives
  direct manipulation, whitespace text nodes do not.
- Hit targets never below 44px. No fake status bar, no fake keyboard: the real
  ones render on top of yours.

---

## 5a. Motion

**A CSS animation only restarts when its NAME changes.** Without this, every
entrance plays once at mount — on a canvas of thirty artboards, before anyone
has looked at it — and never again however much they tap. So each keyframe has a
twin (`rise`/`riseB`, `press`/`pressB`, `grow`/`growB`, `fill`/`fillB`) and every
state change swaps between them:

```js
tick() {
  if (this._seen !== this.state) { this._seen = this.state; this._n = (this._n || 0) + 1; }
  return (this._n % 2) ? '' : 'B';
}
```

Bound into the computed style as `animation-name:rise{tick}`, so the motion
replays on every interaction — which is when a person is actually looking. This
was a real shipped bug in the first two drafts of this design and it looked
exactly like having no motion at all.

The primitives:

    press   620ms  cubic-bezier(0.16, 1, 0.3, 1)   the seal landing: 1.34× → 1, rotate -19° → -8°
    rise    420ms  same curve                       a row or sheet arriving, 8px
    grow    520ms  same curve                       a bar, scaleY from the BASELINE
    fill    520ms  same curve                       a meter, scaleX from its START edge
    turn    320ms  cubic-bezier(0.65, 0, 0.35, 1)   a sheet turning over

A bar grows from the baseline because that is where the axis is; a meter fills
from its start edge because that is where it is measured from. Getting either
origin wrong turns a measurement into a slide.



From `constants/motion.ts`, which already existed and which the first drafts of
this design used none of. Its own comment is the reason to care: sixteen of a
hundred and seven screens animated, each with a duration picked by whoever wrote
it — and inconsistent timing is what the eye notices before colour or layout.

    press    620ms  cubic-bezier(0.16, 1, 0.3, 1)   the seal landing
    rise     420ms  same curve                       a row or sheet arriving
    turn     320ms  cubic-bezier(0.65, 0, 0.35, 1)   a sheet turning over
    base     220ms · instant 90ms · stagger 45ms per sibling, capped at 6

Entering decelerates, leaving accelerates — that asymmetry is what makes a
transition read as physical. `prefers-reduced-motion` and `useReducedMotion`
disable all of it. Nothing rests at `opacity: 0`: the still frame is always the
readable one.

## 6. Icons

Inline SVG, stroke-based, `stroke-width:1.6-1.8`, on a 24 grid, one consistent
style. **Never emoji**, and never an icon font.

---

## 7. Voice

The product's own, taken from its source comments: plain, exact, unsentimental,
and willing to say the uncomfortable thing.

> "A number nobody earned is worse than no number."
> "TDS Deducted ₹0 is a claim about someone's taxes."
> "Built on escrow, not promises."

Never marketing filler. Never a fabricated fact — a missing price or date is a
visibly bracketed placeholder, not an invention. Money is always exact and
always in mono.

---

## 8. Money, stated once so no screen invents its own

Platform fee **5%** · GST on that fee **18%** · TDS under s.194-O **0.1%**
(cut from 1% by the Finance (No. 2) Act 2024, w.e.f. 1 October 2024) · **5%**
where no PAN is on file, under the proviso to s.206AA — not that section's
usual twenty.

Worked example, used consistently across every artboard: a ₹6,000 milestone →
fee ₹300, GST ₹54, TDS ₹6, **creator receives ₹5,640**.

Deducted and deposited are different numbers and are always shown as two. See
[TAX.md](TAX.md).

---

## 8a. Numbers that must reconcile

Every screen that names the same figure names the same figure. The set the
canvases were built against:

| Figure | Value |
|---|---|
| A milestone | ₹6,000 → creator receives **₹5,640** (fee 300, GST 54, TDS 6) |
| A seat on Summer Vibes | ₹16,000 → creator receives ₹15,040 |
| That campaign, 12 of 20 seats | committed ₹1,92,000 · released ₹96,000 · held ₹96,000 · uncommitted ₹1,28,000 |
| 20 seats filled | brand pays ₹3,20,000 = ₹3,00,800 + ₹18,880 fee and GST + ₹320 TDS |

If a screen shows a number that does not fall out of these, it is wrong — not
stylised, wrong. Two sets of money on one screen was a real defect found in
review, and it is the easiest one to reintroduce.

## 8b. What of this is already in the app

The design is not only a canvas. These exist in the codebase now:

| Where | What |
|---|---|
| `constants/theme.ts` | `identity`, `onPaper`, `onInk` — the ink/seal/turmeric/paper palette, added **beside** `palette` rather than replacing it |
| `constants/motion.ts` | `movement` (press/rise/grow/fill/turn) and `mark` (breathe/blink/serration/glance) |
| `components/Seal.tsx` | the living mark: three states, Reanimated, geometry lifted from the icon's own 40-unit viewBox, `useReducedMotion` honoured |
| `components/SealWatch.tsx` | the mark plus its one line of status, positioned. Drop it as the last child of a `flex: 1` parent |
| `app/(tabs)/wallet.tsx` | held for you, or in escrow, depending on who is looking |
| `app/escrow.tsx` | summed from the same escrows the list renders, so the two cannot disagree |
| `app/financial-centre.tsx` | `inEscrow` for a brand, `heldInEscrow` for a creator — two different numbers with the same name, which is why the screen derives it once rather than letting each view decide |
| `app/milestones.tsx` | read off each milestone's **escrow**, never its status: approval and release are two separate steps, and a mark that treated an approved milestone as paid would say the money has moved when it has not |

**Where it deliberately does not go.** `app/withdraw.tsx` has an *available*
balance and no held figure. Showing "nothing held" there would be true of that
number and false of the person — their money is held, just not on this screen.
A screen that cannot answer "what is happening to my money right now" does not
carry the mark, and inventing an answer is worse than leaving it off.

In all three the state is **derived from the money**, never chosen at the call
site. A status light that is right on two screens and wrong on the third is read
as decoration, and then it is not a status light.

`react-native-svg` is deliberately **not** a dependency: the seal is drawn with
Views on rotated axes.

## The mark: the seal, and only the seal

The company used to have two. `components/Logomark.tsx` drew two uprights with
a form suspended between them — "something held between two parties" — and
login and register wore it inside a brand-gradient tile. `web/src/app/icon.svg`
is the seal: a red disc ringed by sixteen dots with an eye inside it.

**The Logomark has been deleted.** Six reasons, in the order they mattered:

1. **The seal is what the rest of the product is made of.** `identity.seal` is
   `#E0402F`, lifted straight out of that icon, and the entire paper-and-seal
   language descends from what a seal *means*. The Logomark has no relationship
   to any of it; it belongs to the orange era that came before.

2. **The seal already works.** `components/Seal.tsx` is an animated mark with
   three states — watching, holding, broken — wired to the screens where money
   is. The Logomark was a static shape on two screens.

3. **Its own file admitted it was fragile.** Three separate notes: it reads as
   a capital **H** if the uprights are equal; the gaps had to be widened from 2
   units to 4 or the three shapes fused at 16px; and it needed a whole
   monochrome mode "for a mark sitting on the brand fill, where the two-tone
   version vanishes." A mark that needs three caveats to survive ordinary use
   is telling you something.

4. **A disc is the most legible silhouette there is at 16px.** Three thin
   uprights become three slivers in a favicon.

5. **The seal says what the company does.** A seal means: this was closed,
   witnessed, and cannot be quietly altered afterwards. That is escrow, exactly.
   "Something suspended between two things" is also true, but it is abstract,
   and it is what a dozen fintech marks already say.

6. **It is distinctive.** Two bars with a shape between them is a crowded
   space. A serrated coin-edge disc with an eye in it is not.

A mark that needs a coloured tile to sit on is a mark that cannot stand on its
own ground, so the gradient tile went with it — the seal is drawn on ink, which
is what those screens already are.

### The assets

All six — icon, splash, favicon, and Android's three adaptive layers — are
regenerated by `scripts/render-icon.py` from the SAME geometry as
`web/src/app/icon.svg`, so the mark and its assets cannot drift the way the
Logomark's did. Run it whenever the SVG changes; if the two disagree, the SVG
wins.

No SVG rasteriser is installed on this machine, so the script draws the mark
with Pillow — it is only circles plus one rounded-bottom rectangle. Three things
it had to get right, each found by looking at the output rather than by
reasoning about it:

- **The mark is wider than its own viewBox.** The outermost serration dot sits
  at 21.2 units from centre on a 40-unit box whose half-width is 20. A browser
  clips that and nobody notices at favicon size; drawn at 1024px it became four
  flat bites out of the coin at N/S/E/W. Sampling the centre line showed red
  stopping dead at 15.59 units where it should have reached 16.54. The mark is
  drawn on a 44-unit frame now, proportions untouched.
- **Resample once.** Rendering at full size and then scaling into place ran
  LANCZOS twice over the same pixels and left visible seams. It renders straight
  at the size it will occupy.
- **Monochrome needs a real hole.** Android tints and masks that layer flat, so
  painting the eye in ink produced a white disc with an ink `i` floating on it —
  and the disc vanished the moment the system painted its own colour behind. The
  eye is punched out of the alpha channel there.

### One thing worth a second opinion

At 1024px, static, the eye reads as an **information glyph** — a dot above a
rounded bar, centred in a disc, is close to the universal ⓘ. In the app it is
38px, animated, and sitting next to money, where it reads as an eye; on a home
screen it may not.

This has not been changed. It is the company's existing mark and redesigning it
is not a rendering decision. If it wants addressing, the smallest change that
would do it is widening the lid or shifting the pupil off-centre so the shape
stops being symmetrical about the vertical axis — but that is a call for whoever
owns the brand.

## 8c. Three things the design refuses to do

These came out of building the screens, and they are product decisions as much
as design ones. They are written here because the reasoning is the part that
gets lost.

**A leaderboard ranks reliability, never earnings.** A ranking on a platform
that is somebody's income is a dangerous object. Earnings are not a skill:
ranking creators by what they were paid tells a new one they are behind at
something they cannot practise. So it ranks deals delivered on time and free of
disputes, it shows only the four creators either side of you — no top to chase
and no bottom to sit at — and it is **off** until somebody asks to be on it. A
ranking nobody opted into is a judgement, not a feature.

**Achievements are checkable facts, never attendance.** No streaks, no expiry,
nothing for opening the app. A creator who takes three months off comes back
with everything they earned. On a platform that is somebody's income, spending
their attention on showing up is a cost with no return to them.

**A subscription never gates earning.** Applying, negotiating, escrow,
withdrawals, the tax statement and the proof of earnings all work on a free
account forever. A platform that charges you to get paid is not a platform, it
is a toll. The paid tier buys tools that make a creator easier to hire, and
cancelling takes none of their record away.

The shared shape: on a product where the money is somebody's livelihood, a
feature that would be merely annoying elsewhere becomes a harm. Where a screen
could push somebody, it explains instead.

## 9. Where the design lives

- **Instilify — Paper and Seal** — 37 phone artboards over four pages: the deal
  (14), money and record (13), alive (4, the character and the two moments it
  is allowed to be big), identity (6).
- **Instilify Brand Console** — 6 desktop artboards at 1440px: campaigns, the
  brief composer, discover, one campaign, the release, and the deliverables
  queue.
- Working `.dc.html` sources live beside each canvas; every change re-seeds from
  those, never from the published page.
- Working `.dc.html` sources and the direction spec are kept alongside it; every
  change re-seeds from those, never from the published page.
