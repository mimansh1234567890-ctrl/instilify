/// <reference types="node" />
//
// Node types are pulled in for THIS FILE ONLY, not through tsconfig's `types`
// array. Adding "node" there would hand `fs`, `path` and `process` to every
// screen in the app, and a React Native bundle that typechecks an `fs` import
// is one that fails at runtime instead of at compile time. A file-scoped
// reference opens the door exactly where a test needs to read source, and
// nowhere else.

import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * No ink tokens on paper.
 *
 * `constants/__tests__/identity.test.ts` proves the paper tones are readable.
 * It cannot prove a screen actually USES them — and the way this design system
 * fails is exactly there: someone wraps a record in <Sheet>, then styles its
 * text with `palette.textDim` because that is what every other screen in the
 * app imports and what autocomplete offers first. The result is a warm grey
 * tuned for #12100F sitting on #F2EAE0 at roughly 1.9:1. Nothing throws.
 *
 * So this walks the screens that render a <Sheet>, works out which styles are
 * used inside one, and fails if any of them reaches for the ink palette.
 *
 * It is deliberately a source scan rather than a render test. The bug is a
 * choice of token, which is visible in the source and invisible in a snapshot.
 */

/** Tokens that only make sense against ink. Surfaces and borders included: a
 *  `palette.surface` fill inside a Sheet is a dark card drawn on a light page. */
const INK_ONLY =
  /palette\.(text|textDim|textGhost|textMuted|textFaint|mint|danger|amber|surface|surfaceRaised|border|borderSoft|borderStrong|bg)\b/g;

/** Comments discuss these tokens on purpose — several explain why they were
 *  removed. Strip them before scanning or the docs fail their own test. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/**
 * Colours handed to something that renders somewhere else.
 *
 * A row on a paper statement opens a bottom sheet, and that sheet is ink
 * chrome — it slides over the whole screen, not over the paper. So the accent
 * it is passed is correctly an ink token even though the CALL sits inside a
 * <Sheet>. Scanning the raw text cannot tell the difference between "paint
 * this paper mint" and "hand mint to a modal", so the call's arguments come
 * out before the scan.
 *
 * This is the one exclusion, and it is narrow on purpose: it names a specific
 * function whose surface is known to be ink. Anything else that wants an
 * exception should get one the same way — by being named here, with the reason.
 */
function stripInkSurfaceCalls(src: string): string {
  return src.replace(/showSheet\((?:[^()]|\([^()]*\))*\)/g, '');
}

/** Every `key: { ... }` in the file's StyleSheet.create block. */
function styleBlocks(src: string): Record<string, string> {
  const at = src.indexOf('StyleSheet.create({');
  if (at < 0) return Object.create(null);
  // Object.create(null), not {} — a lookup for a key like `toLocaleString`
  // would otherwise walk up to Object.prototype and hand back a FUNCTION,
  // which is how this scanner first crashed.
  const out: Record<string, string> = Object.create(null);
  const body = src.slice(at);
  const re = /\n {2}([a-zA-Z][A-Za-z0-9]*): (\{(?:[^{}]|\{[^{}]*\})*\}),/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) out[m[1]] = m[2];
  return out;
}

/** The source between each `<Sheet …>` and its matching `</Sheet>`. */
function sheetRegions(src: string): string[] {
  const regions: string[] = [];
  let depth = 0;
  let buf: string[] = [];
  for (const line of src.split('\n')) {
    // `<Sheet` cannot match inside `</Sheet>`, and an import names it bare.
    const opens = (line.match(/<Sheet[\s/>]/g) ?? []).length;
    const closes = (line.match(/<\/Sheet>/g) ?? []).length;
    if (depth > 0 || opens > 0) buf.push(line);
    depth += opens - closes;
    if (depth <= 0 && buf.length) {
      regions.push(buf.join('\n'));
      buf = [];
      depth = 0;
    }
  }
  return regions;
}

const appDir = join(__dirname, '..');
const screens = readdirSync(appDir)
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => join(appDir, f))
  .concat(
    readdirSync(join(appDir, '(tabs)'))
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => join(appDir, '(tabs)', f)),
  );

const papered = screens.filter((f) => /<Sheet[\s/>]/.test(readFileSync(f, 'utf8')));

describe('paper screens', () => {
  it('exist — this suite is worthless if the pattern is never used', () => {
    expect(papered.length).toBeGreaterThan(0);
  });

  it.each(papered.map((f) => [f.split('/app/')[1], f]))(
    '%s uses no ink-only token on paper',
    (_label, file) => {
      const src = stripInkSurfaceCalls(stripComments(readFileSync(file as string, 'utf8')));
      const styles = styleBlocks(src);
      const offences: string[] = [];

      for (const region of sheetRegions(src)) {
        // Colours written straight into the JSX inside a sheet.
        for (const hit of region.match(INK_ONLY) ?? []) {
          offences.push(`inline ${hit}`);
        }
        // …and the styles that region names.
        // `\b` before the `s` matters: without it `gross.toLocaleString`
        // matches as `s.toLocaleString`, and every identifier ending in "s"
        // feeds this loop a junk style name.
        for (const key of new Set(region.match(/\bs\.([a-zA-Z][A-Za-z0-9]*)/g) ?? [])) {
          const name = key.slice(2);
          for (const hit of (styles[name] ?? '').match(INK_ONLY) ?? []) {
            offences.push(`${name} -> ${hit}`);
          }
        }
      }

      expect(offences).toEqual([]);
    },
  );
});
