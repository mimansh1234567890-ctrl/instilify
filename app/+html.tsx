import { ScrollViewStyleReset } from 'expo-router/html';
import type { ReactNode } from 'react';

// This file is web-only and used to configure the root HTML for every
// web page during static rendering.
// The contents of this function only run in Node.js environments and
// do not have access to the DOM or browser APIs.
export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />

        {/*
          Disable body scrolling on web. This makes ScrollView components work closer to how they do on native.
          However, body scrolling is often nice to have for mobile web. If you want to enable it, remove this line.
        */}
        <ScrollViewStyleReset />

        {/* Using raw CSS styles as an escape-hatch to ensure the background color never flickers in dark-mode. */}
        <style dangerouslySetInnerHTML={{ __html: responsiveBackground }} />
        <style dangerouslySetInnerHTML={{ __html: focusVisible }} />
        {/* Add any additional <head> elements that you want globally available on web... */}
      </head>
      <body>{children}</body>
    </html>
  );
}

const responsiveBackground = `
body {
  background-color: #fff;
}
@media (prefers-color-scheme: dark) {
  body {
    background-color: #000;
  }
}`;

/**
 * The keyboard focus indicator, for every control on the web build.
 *
 * ── What was actually there ────────────────────────────────────────────
 *
 * Nothing of our own. Measured by tabbing through the running app with real
 * key events: all 828 focusable controls across 108 routes fell back to
 * Chrome's default, `outline: auto 1px rgb(0, 95, 204)`. Against the app's own
 * surfaces that blue measures 3.16:1 on the ground, 2.97:1 on `surface`,
 * 2.84:1 on `surfaceRaised`, 2.63:1 on `surfaceHigh` and 2.11:1 on a filled
 * primary button — below the 3:1 a focus indicator needs on all but the
 * darkest ground, and worst exactly where the primary action is.
 *
 * (An earlier pass reported no focus ring at all on every control. That was
 * wrong: it focused elements with `el.focus()`, which does not put Chrome into
 * `:focus-visible`. Every number above comes from dispatched Tab keys.)
 *
 * ── Why this shape ────────────────────────────────────────────────────
 *
 * `#EDE7E3` is the app's own text colour, so nothing new enters the palette.
 * It measures 15.44:1 on the ground and 12.86:1 on the lightest surface.
 *
 * The 2px offset puts the ring *outside* the control. That matters for the one
 * case a single colour cannot cover: on a filled orange button the same light
 * ring drawn inside would be 2.31:1 against the fill. Sitting just outside, it
 * lands on the dark surface behind the button instead, where it reads at full
 * contrast. No colour clears 3:1 against both `#14100E` and `#F2762E`, so the
 * ring is placed rather than recoloured.
 *
 * `outline` and not `box-shadow` or a border: outline takes no space, so
 * nothing moves when a control is focused, and it follows the element's own
 * border radius.
 *
 * There is no `outline: none` here and none anywhere else in the app — the
 * ring is only ever added. Browsers without `:focus-visible` get the same ring
 * on plain `:focus`, which shows it after a mouse press too; that is the safe
 * direction to fail.
 *
 * `components/__tests__/focusVisible.test.tsx` fails if this rule stops
 * covering the shared primitives.
 */
const focusVisible = `
:focus-visible {
  outline: 2px solid #EDE7E3;
  outline-offset: 2px;
}
@supports not selector(:focus-visible) {
  :focus {
    outline: 2px solid #EDE7E3;
    outline-offset: 2px;
  }
}
`;
