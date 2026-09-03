/**
 * Every server route is reachable from the app, or is listed here with a reason.
 *
 * `reachableCapabilities.test.ts` asks the opposite question — that the app's
 * promises have backing. This one asks what the server can do that the app
 * cannot, which is where this codebase's most expensive defects have hidden:
 *
 *   - Thirteen `/ops` endpoints behind a StaffGuard with no client method, no
 *     screen, and no way in from settings.
 *   - `GET /gamification/performance`, a carefully written method that returns
 *     null rather than a flattering default — and had never been called. The
 *     path the app *did* read had not learned the same lesson, and was telling
 *     new creators they complete 0% of their work.
 *   - `GET /ops/tasks/dead`, counted on the operations overview and linked to a
 *     queue that did not list it. `opsRetryTask` existed with nothing to retry
 *     from.
 *
 * None of those were visible from the app's own source. The only way to see
 * them is from the server's side, which is what this does.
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

type Route = { verb: string; path: string; file: string };

function serverRoutes(): Route[] {
  const out: Route[] = [];
  for (const file of walk('server/src').filter((f) => /\.controller\.ts$/.test(f))) {
    const src = fs.readFileSync(file, 'utf8');
    const controller = /@Controller\(\s*'([^']*)'\s*\)/.exec(src)?.[1];
    if (controller === undefined) continue;
    for (const m of src.matchAll(/@(Get|Post|Patch|Put|Delete)\(\s*(?:'([^']*)')?\s*\)/g)) {
      const sub = (m[2] ?? '').replace(/^\//, '');
      out.push({
        verb: m[1].toUpperCase(),
        path: '/' + [controller, sub].filter(Boolean).join('/'),
        file: file.replace('server/src/', ''),
      });
    }
  }
  return out;
}

/**
 * Everything the app could send, as one blob.
 *
 * Matched on the literal part of a route rather than the whole shape: the
 * client builds paths with nested template literals — `` `/wallet/transactions${page
 * ? `?page=${page}` : ''}` `` — which no reasonable regex parses. The prefix
 * before the first `:param` is a literal the client must contain somewhere.
 */
function clientSource(): string {
  return ['lib', 'app', 'components']
    .flatMap((d) => walk(d))
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');
}

function literalPrefix(routePath: string): string {
  const kept: string[] = [];
  for (const seg of routePath.split('/').filter(Boolean)) {
    if (seg.startsWith(':')) break;
    kept.push(seg);
  }
  return '/' + kept.join('/');
}

/**
 * Routes the app deliberately does not call because something else already
 * answers the same question.
 *
 * A separate list from NOT_FOR_THE_APP below, because the reason is different in kind
 * and weaker: these *could* be called, and the judgement is that a second
 * source for a number already on screen is worse than not having it. That is
 * the "one card disagreeing with itself" defect this codebase has fixed once
 * already — a hero saying "₹1.43K held for you" over a wallet saying "₹1,425".
 *
 * An entry here is a claim that can go stale. If the covering endpoint is
 * removed or stops returning the field, this list is where to look.
 */
const SUPERSEDED: Record<string, string> = {
  '/gamification/badges/mine':
    'GET /gamification/badges/progress returns every badge with progress, earned ones included — a superset. /achievements calls that.',
  '/gamification/performance':
    'Everything it returns reaches the app already: the reputation figures through GET /gamification/score (api.myReputation), and earnings, deals and rating through GET /analytics/creator-dashboard. Only milestoneBreakdown and contentPieces are unique to it, and neither is worth a third source of numbers already on screen.',
};

/**
 * Routes nothing in the app is supposed to call.
 *
 * Each needs a reason, and the reason has to be about *who* calls it — not
 * "we haven't got to it yet". A route waiting for a screen belongs in the
 * failure list, not here.
 */
const NOT_FOR_THE_APP: Record<string, string> = {
  '/health/live': 'the orchestrator, to decide whether to restart the container',
  '/health/ready': 'the load balancer, to decide whether to send traffic',
  '/metrics': 'the metrics scraper, with its own token',
  '/webhooks/cashfree': 'the payment provider, calling us',
  '/social-accounts/callback/:platform': 'the OAuth provider redirecting a browser, not a fetch',
};

describe('what the server can do that the app cannot', () => {
  const routes = serverRoutes();
  const client = clientSource();

  it('finds the controllers at all', () => {
    // Without this, an empty route list would make every assertion below pass
    // by finding nothing to complain about.
    expect(routes.length).toBeGreaterThan(150);
  });

  it('has no route that is unreachable and unexplained', () => {
    const unreachable = routes
      .filter((r) => !client.includes(literalPrefix(r.path)))
      .filter((r) => !(r.path in NOT_FOR_THE_APP) && !(r.path in SUPERSEDED))
      .map((r) => `${r.verb} ${r.path}  (${r.file})`);

    expect(unreachable).toEqual([]);
  });

  it('lists nothing under NOT_FOR_THE_APP that the app turns out to call', () => {
    // The allowlist decays the other way too: a route that gains a caller
    // should stop being described as one nothing calls.
    const stale = Object.keys(NOT_FOR_THE_APP).filter((p) => client.includes(literalPrefix(p)));
    expect(stale).toEqual([]);
  });

  it('names an actual server route in every allowlist entry', () => {
    // A route that is renamed or deleted leaves its excuse behind, and the
    // excuse then silently covers nothing.
    const known = new Set(routes.map((r) => r.path));
    const ghosts = [...Object.keys(NOT_FOR_THE_APP), ...Object.keys(SUPERSEDED)]
      .filter((p) => !known.has(p));
    expect(ghosts).toEqual([]);
  });

  it('still has the endpoints that supersede the ones listed as superseded', () => {
    // The claim in SUPERSEDED is that something else covers it. If the cover
    // goes, the entry becomes an excuse for a genuine gap.
    const known = new Set(routes.map((r) => r.path));
    for (const covering of ['/gamification/badges/progress', '/gamification/score', '/analytics/creator-dashboard']) {
      expect(known.has(covering)).toBe(true);
    }
  });
});
