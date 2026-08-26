/**
 * No factual figure may be written into a screen.
 *
 * Every number a user reads about themselves has to come from somewhere: an
 * endpoint, a value derived from one, or demo data that says it is demo. A
 * figure typed into the source has none of those, and it is indistinguishable
 * on screen from one that does.
 *
 * This has been found and removed repeatedly — ₹18.4 Lakhs of Wrapped
 * earnings, Trust 92 on the profile tab, "+420K followers" on growth, a
 * ₹12,50,000 tax summary in documents, 9.55M portfolio views, five fixed rate
 * card prices, and a "Top Performer" reel with 4.5M views on a screen whose
 * endpoint returns an empty array.
 *
 * That last one survived three earlier scans because it was bare JSX text —
 * `<Text>4.5M</Text>` — and the scans looked for quoted strings. Both forms
 * are checked here.
 *
 * Copy is exempt. "Earn more", "up to 50MB", a placeholder in an input and a
 * CSS width are not claims about the reader.
 */

const fs = jest.requireActual<{
  readFileSync(p: string, encoding: string): string;
  readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
}>('fs');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(full);
    return /\.tsx$/.test(e.name) ? [full] : [];
  });
}

/** Strip comments; several files quote the figures they removed, deliberately. */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/**
 * Screens whose figures are demo data behind a visible DEMO marker.
 *
 * analytics renders `seriesFor` only when the API has not answered, and shows
 * a DEMO tag in the header while it does. mockData is the offline campaign
 * list the Campaigns tab labels the same way.
 */
const DEMO_ALLOWED = ['app/analytics.tsx'];

describe('no fabricated figures', () => {
  const files = walk('app').concat(walk('components'));

  it('finds the screens to check', () => {
    expect(files.length).toBeGreaterThan(80);
  });

  it('has no rupee amount typed into a screen', () => {
    const found: string[] = [];
    for (const file of files) {
      if (DEMO_ALLOWED.includes(file)) continue;
      code(fs.readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          // '₹12,50,000' as a string, or >₹12,50,000< as JSX text.
          const m = /'₹[\d,]{3,}'|>\s*₹[\d,]{3,}\s*</.exec(line);
          if (!m) return;
          // Quick-amount buttons offer a value to pick; they claim nothing.
          if (/QUICK_AMOUNTS|placeholder/i.test(line)) return;
          found.push(`${file}:${i + 1} ${line.trim().slice(0, 70)}`);
        });
    }
    expect(found).toEqual([]);
  });

  it('has no follower or view count typed into a screen', () => {
    const found: string[] = [];
    for (const file of files) {
      if (DEMO_ALLOWED.includes(file)) continue;
      code(fs.readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          const m = /'\d+(?:\.\d+)?\s?(?:M|K|Cr|L)'|>\s*\d+(?:\.\d+)?\s?(?:M|K|Cr)\s*</.exec(line);
          if (!m) return;
          found.push(`${file}:${i + 1} ${line.trim().slice(0, 70)}`);
        });
    }
    expect(found).toEqual([]);
  });

  it('has no engagement or completion percentage typed into a screen', () => {
    const found: string[] = [];
    for (const file of files) {
      if (DEMO_ALLOWED.includes(file)) continue;
      code(fs.readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          // A percentage as a value, not as a CSS width.
          const m = /'\d{1,3}(?:\.\d+)?%'/.exec(line);
          if (!m) return;
          if (/width|height|top|left|right|bottom|flex|translate|maxWidth|minWidth/i.test(line)) return;
          // A zero is a measurement, not a claim: it is what an account with
          // no activity actually has.
          if (/'0(?:\.0)?%'/.test(m[0])) return;
          found.push(`${file}:${i + 1} ${line.trim().slice(0, 70)}`);
        });
    }
    expect(found).toEqual([]);
  });
});
