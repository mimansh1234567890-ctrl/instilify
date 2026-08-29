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

  /**
   * A random number is a typed-in figure that changes on every render.
   *
   * The three checks above look for literals, and a literal is not the only
   * way to invent a metric. `app/connect-socials.tsx` fabricates a whole
   * connected account after a two-second setTimeout under a comment reading
   * "Simulate OAuth flow" — a random username, `status: 'CONNECTED'`,
   * `followers: Math.floor(Math.random() * 500000) + 10000`, a hardcoded
   * 1,200,000 views — and then raises a success toast saying the platform was
   * connected. Nothing is sent to any server. `app/collab-finder.tsx` renders
   * `Math.floor(Math.random() * 20 + 80)}% Match` straight into the JSX, so
   * the same two creators score differently every time the list redraws.
   *
   * This platform's claim about social numbers is that they are verified
   * rather than stated. A number the app made up is worse than a stated one:
   * the creator did not even choose it, and nobody can tell by looking.
   *
   * Random is fine for a key, an id or a jitter — those are not read as facts.
   */
  it('does not invent a figure with Math.random', () => {
    const found: string[] = [];
    for (const file of files) {
      code(fs.readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          if (!/Math\.random/.test(line)) return;
          // Identifiers and animation jitter are not claims about anyone.
          if (/\bid\b|key=|\.toString\(36\)|delay|jitter|seed|shuffle/i.test(line)) return;
          found.push(`${file}:${i + 1} ${line.trim().slice(0, 80)}`);
        });
    }
    expect(found).toEqual([]);
  });

  /**
   * A success message has to wait for something that can fail.
   *
   * `setTimeout` followed by a success toast is a claim that an operation
   * completed, made by a timer. connect-socials reports "Successfully
   * connected Instagram" two seconds after the tap, with no request in
   * between; discover's pull-to-refresh reported "Feed refreshed — N creators
   * found" after 1,200ms without fetching anything, using the count it already
   * had. Both were indistinguishable on screen from the real thing.
   */
  it('does not report success from inside a setTimeout', () => {
    const found: string[] = [];
    for (const file of files) {
      const src = code(fs.readFileSync(file, 'utf8'));
      // The body of a setTimeout callback, up to its closing `}, <ms>)`.
      for (const m of src.matchAll(/setTimeout\(\s*(?:async\s*)?\(\)\s*=>\s*\{([\s\S]*?)\}\s*,\s*\d+\s*\)/g)) {
        if (!/showToast\(\s*'success'|Toast\.show\(\s*\{\s*type:\s*'success'/.test(m[1])) continue;
        const line = src.slice(0, m.index).split('\n').length;
        found.push(`${file}:${line} success reported from a timer, not from a response`);
      }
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
  /**
   * The regexes above all ask how a number is spelled. That is the wrong
   * question, and it left a hole: `app/proposals.tsx` carries three invented
   * deals written as `money(150000)` — no rupee sign, no grouped digits,
   * nothing for a currency pattern to match — and every detector above passed
   * it. The screen renders them, because the endpoint returns an empty list
   * and the load falls back to the literal.
   *
   * The structural question holds however the figures are written: does a
   * screen carry a collection of records it made up? A name like DUMMY_DATA
   * is the author saying so.
   *
   * Fixed content that describes the product — pricing tiers, FAQ entries —
   * is not this. What this finds is a stand-in for records belonging to the
   * account looking at the screen.
   *
   * The list is empty, which is where it was always headed.
   *
   * It held `proposals` and `content-performance` — three invented deals with
   * Nike and GymShark on them, and three invented posts with view counts —
   * written into the assertion rather than an ignore list precisely so that
   * cleaning them would fail this test and force the list down. Both were in
   * another agent's working tree at the time. That tree is committed, the
   * fallbacks are gone, and the empty states they were hiding are reachable.
   */
  it('invents records on no screen at all', () => {
    const found: string[] = [];
    for (const file of files) {
      if (DEMO_ALLOWED.includes(file)) continue;
      code(fs.readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line) => {
          if (!/\b(?:DUMMY|MOCK|FAKE|SAMPLE|PLACEHOLDER)[A-Z_]*\s*(?::[^=]*)?=/.test(line)) return;
          if (!found.includes(file)) found.push(file);
        });
    }
    expect(found.sort()).toEqual([]);
  });
});
