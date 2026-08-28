/**
 * Dialogs that only exist on one platform.
 *
 * `Alert.alert` has no implementation in React Native Web: no dialog, no
 * handler, no error. `Alert.prompt` is narrower still — iOS only, so it is
 * `undefined` on Android as well.
 *
 * Both have already cost this product real controls. `lib/confirm.ts` was
 * written after twenty-one call sites were found dead the same way, and two
 * more turned up after that: deleting an account opened nothing on web, and
 * filing a dispute was written `Alert.prompt?.(…)` so the button took the tap
 * and did nothing at all. A third, declining an application, fell through to
 * doing it immediately with no dialog — the dangerous version of the same bug.
 *
 * `confirm()` covers yes-or-no and `ReasonPrompt` covers "say why". Neither has
 * a platform hole, so a screen reaching past them is reaching for a control
 * that will not work for two thirds of its users.
 */
/* Typed inline: `@types/node` is not in the app's tsconfig, and the guard
   needs nothing from it beyond these two. */
const fs = jest.requireActual<{
  readFileSync(p: string, encoding: string): string;
  readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
}>('fs');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(full);
    return /\.tsx?$/.test(e.name) ? [full] : [];
  });
}

/** Strip comments — several files describe the bug they fixed. */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

describe('platform-specific dialogs', () => {
  const files = walk('app').concat(walk('components'));

  it('finds the screens to check', () => {
    expect(files.length).toBeGreaterThan(80);
  });

  /**
   * The two below are live defects in files held uncommitted by another agent,
   * written into the assertion rather than an ignore list so neither can be
   * forgotten: a third screen reaching for one of these fails this test, and so
   * does cleaning one of these two without shortening the list. The target is
   * an empty array.
   */
  it('is reached for on exactly the two screens already known to', () => {
    const found: string[] = [];
    for (const file of files) {
      code(fs.readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line) => {
          if (!/\bAlert\.(alert|prompt)\b/.test(line)) return;
          if (!found.includes(file)) found.push(file);
        });
    }
    expect(found.sort()).toEqual(['app/campaign-detail.tsx', 'app/connect-socials.tsx']);
  });
});
