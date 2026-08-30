# Accessibility audit

Every number in `docs/accessibility-certification.md` comes from here, run
against the app in a real browser. Nothing in it is inferred from source.

## Running it

The dev stack has to be up (`npm run web` on :8081, the API on :3001) and a
Chrome started with `--remote-debugging-port=9222`.

```bash
# every route the app can reach
node scripts/a11y/certify.mjs creator@demo.instilify.test demopassword123 \
  $(node scripts/a11y/routes.mjs | tr '\n' ' ')
```

It writes `certify.json` beside itself and prints one line per route.

## What it measures, and how

**Focus is measured with dispatched Tab keys, never `el.focus()`.** A
programmatic focus does not put Chrome into `:focus-visible`, so a probe built
on it reports a missing focus ring on an app that has one. An earlier pass in
this repository did exactly that and reported 770 controls with no ring; the
real number was zero, and the real defect was a different one — the ring came
from Chrome's default and was too low-contrast against this app's surfaces.

Per route:

| measurement | how |
| --- | --- |
| interactive controls | every focusable selector, minus containers that only wrap another control |
| tab stops | real `Input.dispatchKeyEvent` Tab presses, until the order wraps |
| focus ring | computed `outline`/`box-shadow` on the element that Tab actually reached |
| ring contrast | ring colour against the first non-transparent background above it |
| keyboard trap | five consecutive Tab presses that do not move |
| mouse-only ring | a click on a freshly loaded page, excluding text fields (where `:focus-visible` is meant to match) and controls that navigate |
| accessible name | `aria-label`, `title`, `placeholder` or text — with Private Use Area codepoints stripped, because an icon-font glyph is not a name |
| target size | bounding box against 24×24 (WCAG 2.5.8) and the 44×44 platform guideline |
| headings | `role="heading"` and `h1`–`h4` |
| form labels | inputs with neither a name nor a `<label>` |
| live regions | `aria-live`, `role="alert"`, `role="status"` |

## What it cannot tell you

It reads the DOM a screen reader would read. It does not run a screen reader,
so it cannot tell you whether VoiceOver or NVDA announces something *well* —
only whether there is anything there to announce. That gap is stated in the
certification rather than papered over.
