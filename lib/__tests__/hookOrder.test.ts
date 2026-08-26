import { findHookOrderViolations } from '../hookOrder';

/**
 * No hook may run after a conditional return.
 *
 * This class has shipped twice. In `app/_layout.tsx` a `useReducedMotion()`
 * went in below `if (!ready) return <LoadingScreen />` and the app crashed on
 * every launch; typecheck passed, 262 tests passed and CI was green. In
 * `app/crm.tsx` a `useServerData()` went in below `if (loading) return` and
 * every visit to the CRM bounced to the home tab, which reads as a routing
 * bug from the outside.
 *
 * The detector walks the TypeScript AST rather than matching text, because a
 * `return` inside a callback, a nested component or a JSX attribute is not an
 * early return from the enclosing function and no regex separates those
 * reliably — four earlier attempts at brace-counting in this repo each got a
 * different answer.
 */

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

describe('hook order', () => {
  it('flags a hook below an early return', () => {
    const bad = `
      function Screen() {
        const [loading] = useState(true);
        if (loading) return null;
        const value = useMemo(() => 1, []);
        return value;
      }
    `;
    const found = findHookOrderViolations('bad.tsx', bad);
    expect(found).toHaveLength(1);
    expect(found[0].hook).toBe('useMemo');
  });

  it('accepts hooks that all precede the early return', () => {
    const good = `
      function Screen() {
        const [loading] = useState(true);
        const value = useMemo(() => 1, []);
        if (loading) return null;
        return value;
      }
    `;
    expect(findHookOrderViolations('good.tsx', good)).toEqual([]);
  });

  it('does not count a return inside a callback as an early return', () => {
    // The failure mode of every regex attempt: `return` here exits the
    // callback, not the component.
    const fine = `
      function Screen() {
        const items = useMemo(() => {
          if (!x) return [];
          return [1];
        }, []);
        const other = useCallback(() => {}, []);
        return items.concat(other);
      }
    `;
    expect(findHookOrderViolations('fine.tsx', fine)).toEqual([]);
  });

  it('does not count a nested component\'s early return against its parent', () => {
    const fine = `
      function Parent() {
        const a = useState(1);
        function Child() {
          if (!a) return null;
          return a;
        }
        const b = useMemo(() => 2, []);
        return b;
      }
    `;
    expect(findHookOrderViolations('nested.tsx', fine)).toEqual([]);
  });

  it('has none anywhere in app/, components/ or lib/', () => {
    const files = [...walk('app'), ...walk('components'), ...walk('lib')];
    expect(files.length).toBeGreaterThan(80);

    const violations = files.flatMap((f) =>
      findHookOrderViolations(f, fs.readFileSync(f, 'utf8')),
    );

    expect(
      violations.map((v) => `${v.file}:${v.line} ${v.hook}() after the return on line ${v.returnLine}`),
    ).toEqual([]);
  });
});
