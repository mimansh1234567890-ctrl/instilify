# Screen renders

Twelve of the sixteen papered screens, rendered at **1170 × 2532** — a real
iPhone's pixel dimensions, so they drop into a deck, a pitch or an App Store
listing without being resampled.

`instilify-screens-contact-sheet.png` is all twelve on one sheet, each cropped
to its own content rather than to the full 844pt frame.

## How they are made

They are **not screenshots of the running app**, and they are not drawn by hand.
The gallery page is written in HTML against the same tokens the app uses —
`identity`, `onPaper`, `onInk`, `figure` — and rendered by headless Chrome at
`--force-device-scale-factor=3`.

That matters more than it sounds: it means the renders cannot flatter the
product. If a contrast ratio is wrong in `constants/theme.ts`, it is wrong here
too, in the same way, on the same pixels.

## Regenerating them

The source is the published gallery page. Re-render with:

```
chrome --headless=new --force-device-scale-factor=3 \
       --window-size=390,844 --screenshot=<name>.png <page>.html
```

## What they are honest about

- Every figure derives from one worked deal: **₹1,00,000** from Kaya Beauty to
  Ananya Rao — fee ₹5,000, GST ₹900, TDS ₹100, creator receives **₹94,000**,
  split ₹56,400 and ₹37,600. Add them up; they reconcile across every screen.
- Brand names are the app's own demo brands. **No real company appears**, and
  none should until one is genuinely a customer.
- There is no photography in any of them, because none was available to use.
