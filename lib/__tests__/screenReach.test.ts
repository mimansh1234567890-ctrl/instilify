/**
 * Every screen can be opened, or is listed here with a reason.
 *
 * `serverReach.test.ts` asks what the server can do that the app cannot. This
 * asks the same question one layer up: what the app has built that nobody can
 * reach. Both defects hide the same way — the work exists, it looks finished
 * in a file listing, and only a person trying to use the product finds out.
 *
 * The sweep that produced this list found twenty-three. Several are
 * substantial: `growth-tracker` is 345 lines, `milestones` 377,
 * `content-library` 266, `payouts` 234 — and `payouts` had already had a
 * hardcoded ₹25K taken out of it by somebody who never noticed it could not be
 * opened. `payouts` is wired up in the same change as this file, which is why
 * twenty-two are listed.
 *
 * A screen is reachable when its route appears as a quoted string anywhere
 * else — `router.push('/x')`, `pathname: '/x'`, `href="/x"`, or a `route: '/x'`
 * field a menu maps over. That is deliberately loose: the question is whether
 * anything at all names it, and a route no file mentions is one no tap can
 * arrive at.
 */

const fs = jest.requireActual<{
  readFileSync(p: string, encoding: string): string;
  readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
}>('fs');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      return /node_modules|__tests__|\.expo|dist/.test(e.name) ? [] : walk(full);
    }
    return [full];
  });
}

/** The tab bar is navigation; a screen it names needs no other way in. */
function tabScreens(): Set<string> {
  const layout = fs.readFileSync('app/(tabs)/_layout.tsx', 'utf8');
  return new Set([...layout.matchAll(/name="([\w-]+)"/g)].map((m) => m[1]));
}

/**
 * Routes expo-router would create, minus the ones navigation does not apply to.
 *
 * `_layout` and `+html` are framework files. An `index` is a directory's own
 * landing screen, reached by opening the directory. A `[param]` route is opened
 * with a value that no literal string can match, and `serverReach` documents
 * the same limitation on the server side.
 */
function screens(): { route: string; file: string }[] {
  const tabs = tabScreens();
  return walk('app')
    .filter((f) => f.endsWith('.tsx'))
    .map((file) => ({ file, name: file.split('/').pop()!.replace('.tsx', '') }))
    .filter(({ file, name }) => {
      if (name.startsWith('_') || name.startsWith('+') || name === 'index') return false;
      if (name.includes('[')) return false;
      if (file.includes('(tabs)') && tabs.has(name)) return false;
      return true;
    })
    /**
     * The route is the whole path under `app/`, not the filename.
     *
     * Deriving it from the basename alone put `app/admin/ledger.tsx` at
     * `/ledger` and then reported it unreachable, because everything that
     * opens it says `/admin/ledger`. A guard that invents routes is worse than
     * one that misses them — the invented ones get excused, and the excuse
     * then covers nothing. `serverReach` learned the same lesson about
     * controller prefixes.
     */
    .map(({ file }) => ({
      route: '/' + file.replace(/^app\//, '').replace(/\.tsx$/, '').replace(/\(tabs\)\//, ''),
      file,
    }));
}

/** Everything that could name a route. */
function appSource(): { file: string; text: string }[] {
  return ['app', 'components', 'lib']
    .flatMap((d) => walk(d))
    .filter((f) => /\.tsx?$/.test(f))
    .map((file) => ({ file, text: fs.readFileSync(file, 'utf8') }));
}

/**
 * Screens that exist and nothing opens.
 *
 * Every entry is work already done that no user can reach. They are listed so
 * the guard fails on the *next* one rather than drowning in these, and the
 * count is asserted so the list cannot quietly grow. Removing an entry because
 * it was wired up is the expected direction of travel; the test fails if one
 * is listed and turns out to be reachable, so a fixed gap cannot sit here
 * pretending to be open.
 *
 * The reasons are honest about what is not known: nobody has decided where
 * most of these belong, and inventing a menu entry for each would be a worse
 * answer than saying so.
 */
const NO_WAY_IN: Record<string, string> = {
  '/ai-insights': 'AI campaign insights; no decision on where this belongs',
  '/audience': 'audience demographics; overlaps the creator profile, unplaced',
  '/campaign-analytics': 'per-campaign analytics; campaign detail has its own summary',
  '/caption-generator': 'AI captions; the strategy review said not to build this, and it was built',
  '/collab-finder': 'creator-to-creator collaboration; a product idea with no home',
  '/content-library': 'a creator’s content archive, unplaced',
  '/content-performance': 'per-post performance, unplaced',
  '/content-review': 'brand review of submitted content; milestone review covers this today',
  '/content-scheduler': 'scheduling posts; nothing schedules anything server-side',
  '/creator-wrapped': 'a year-in-review; seasonal, never wired',
  '/file-browser': 'uploaded files; no menu entry',
  '/growth-tracker': 'follower growth over time; needs the social sync that is credential-blocked',
  '/hashtag-research': 'hashtag analytics, unplaced',
  '/leaderboard': 'creator ranking; a product decision nobody has made',
  '/media-kit-editor': 'media kit editing; the media kit itself is reachable',
  '/outreach-templates': 'message templates for brands, unplaced',
  '/revenue-analytics': 'revenue charts; overlaps /reports, which is reachable',
  '/subscription': 'paid tiers; SubscriptionTier has only FREE in use',

  /**
   * Superseded rather than unplaced: `/work` reads the same `api.myWork()` and
   * `/milestone` does the submitting. Two screens over one list is how they
   * come to disagree, so this one is the copy to remove rather than the one to
   * wire up.
   */
  '/milestones': 'superseded by /work, which reads the same api.myWork()',

  '/platform-breakdown': 'follower split by platform; needs the social sync that is credential-blocked',
  '/portfolio': 'a creator’s portfolio; the media kit covers this today, unplaced',
};

describe('what the app has built that nobody can open', () => {
  const all = screens();
  const source = appSource();

  it('finds the screens at all', () => {
    // Without this, an empty list would make the assertion below pass by
    // having nothing to complain about — the shape of green this codebase has
    // been bitten by before.
    expect(all.length).toBeGreaterThan(80);
  });

  /** Whether anything outside a screen's own file names its route. */
  const isReached = (route: string, ownFile: string) =>
    source.some(
      ({ file, text }) =>
        file !== ownFile &&
        (text.includes(`'${route}'`) || text.includes(`"${route}"`) || text.includes(`\`${route}\``)),
    );

  it('has no screen that is unreachable and unexplained', () => {
    const unreachable = all
      .filter(({ route, file }) => !isReached(route, file))
      .filter(({ route }) => !(route in NO_WAY_IN))
      .map(({ route, file }) => `${route}  (${file})`);

    expect(unreachable).toEqual([]);
  });

  it('lists nothing under NO_WAY_IN that has since been wired up', () => {
    // The direction of travel is entries leaving. One that is reachable and
    // still listed makes the whole list untrustworthy.
    const wired = Object.keys(NO_WAY_IN).filter((route) => {
      const screen = all.find((s) => s.route === route);
      return screen && isReached(route, screen.file);
    });
    expect(wired).toEqual([]);
  });

  it('names a screen that exists in every entry', () => {
    // A screen that is renamed or deleted leaves its excuse behind, and the
    // excuse then silently covers nothing.
    const routes = new Set(all.map((s) => s.route));
    expect(Object.keys(NO_WAY_IN).filter((r) => !routes.has(r))).toEqual([]);
  });

  it('has not grown the list of screens nobody can open', () => {
    // Twenty-one. `/tracking-links` left the list when it turned out to be
    // the only entry that was a bug rather than a decision — and the link it
    // copied was a 404 in every environment, so nobody had ever used it.
    //
    // Twenty-two before that.
    //
    // The first count said nineteen and was wrong: a loose grep had treated
    // `'/discover/platform-breakdown'` in the API client as navigation to
    // `/platform-breakdown`. An API path is not a way in.
    //
    // The number is asserted rather than described so a twentieth has to be a
    // decision somebody makes on purpose, and so shrinking it is a deliberate
    // edit rather than something that drifts.
    expect(Object.keys(NO_WAY_IN)).toHaveLength(21);
  });
});
