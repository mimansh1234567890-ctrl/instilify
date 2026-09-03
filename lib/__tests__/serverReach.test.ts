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
    /**
     * A bare `@Controller()` is a prefix of nothing, not a file to skip.
     *
     * Ten controllers here declare it that way and put the full path on each
     * route — content, offers, milestones, reviews, receipts and five more.
     * The first version of this required a quoted argument and `continue`d
     * without one, so those ten were never examined at all. The guard reported
     * a clean sweep of about two thirds of the server, which is the most
     * expensive kind of green.
     */
    /**
     * Every `@Controller` in the file, with where it sits.
     *
     * The first version took only the first one, and three files here declare
     * two classes: receipts, checkout, and safety. Every route in the second
     * class was given the first class's prefix — so `POST /ops/reports/:id/decide`
     * was recorded as `POST /safety/:id/decide`, a path that does not exist,
     * while the real one was never checked at all. A guard that invents routes
     * is worse than one that misses them, because the invented ones get
     * excused in the lists below and the excuse then covers nothing.
     */
    const controllers = [...src.matchAll(/@Controller\(\s*(?:'([^']*)')?\s*\)/g)].map((m) => ({
      at: m.index ?? 0,
      prefix: m[1] ?? '',
    }));
    if (controllers.length === 0) continue;

    for (const m of src.matchAll(/@(Get|Post|Patch|Put|Delete)\(\s*(?:'([^']*)')?\s*\)/g)) {
      const at = m.index ?? 0;
      // The class a route belongs to is the last one declared above it.
      const owner = controllers.filter((c) => c.at < at).pop();
      if (!owner) continue;
      const sub = (m[2] ?? '').replace(/^\//, '');
      out.push({
        verb: m[1].toUpperCase(),
        path: '/' + [owner.prefix, sub].filter(Boolean).join('/'),
        file: file.replace('server/src/', ''),
      });
    }
  }
  return out;
}

/**
 * Everything the app could send, with its template holes flattened.
 *
 * The client builds paths with nested template literals — `` `/wallet/transactions${page
 * ? `?page=${page}` : ''}` `` — which no reasonable regex parses into segments.
 * Replacing every `${...}` with a single placeholder makes the *shape*
 * comparable without having to understand the expression inside.
 */
function clientSource(): string {
  return ['lib', 'app', 'components']
    .flatMap((d) => walk(d))
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n')
    // Innermost first, repeatedly, so nested holes collapse too.
    .replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '\u0001');
}

/**
 * A route's whole shape, as a pattern the flattened client source must match.
 *
 * The first version of this matched only the literal prefix before the first
 * `:param`, and that was too weak to be worth having: `/content/:id/licences`
 * reduced to `/content`, which the client contains for a dozen other reasons —
 * so a fully built licensing API with no screen in front of it passed the
 * guard. A guard that passes what it exists to catch is worse than none,
 * because it is also believed.
 *
 * Every segment is required now, in order. A `:param` matches the placeholder
 * a template hole flattened to, or a literal id the client happens to inline.
 */
function routePattern(routePath: string): RegExp {
  const body = routePath
    .split('/')
    .filter(Boolean)
    .map((seg) =>
      seg.startsWith(':')
        ? '(?:\\u0001|[A-Za-z0-9._-]+)'
        : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('/');
  return new RegExp('/' + body + '(?![A-Za-z0-9._-])');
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
/**
 * Routes the client reaches, but builds with a variable where the route has a
 * literal — so no pattern can see them.
 *
 * `api.decideCancellation` sends `` `/cancellations/${id}/${decision}` ``. The
 * word "accept" never appears in the client, and demanding it would only push
 * someone to write three near-identical methods to satisfy a test.
 */
const REACHED_DYNAMICALLY: Record<string, string> = {
  '/cancellations/:id/accept': 'api.decideCancellation builds the last segment from `decision`',
  '/cancellations/:id/reject': 'api.decideCancellation builds the last segment from `decision`',
  '/cancellations/:id/withdraw': 'api.decideCancellation builds the last segment from `decision`',
};

/**
 * Server capability with no surface in the app — recorded, not excused.
 *
 * Every entry is a thing the product can do and cannot be asked to do. They
 * are listed so the guard fails on the *next* one rather than drowning in
 * these, and the count is asserted so the list cannot quietly grow. Removing
 * an entry because it was built is the expected direction of travel; the test
 * fails if one is listed and turns out to be reachable, so a fixed gap cannot
 * sit here pretending to be open.
 */
const NO_SURFACE_YET: Record<string, string> = {
  '/gamification/score/:userId': "another creator's reputation score; the app only asks for its own",
};

const NOT_FOR_THE_APP: Record<string, string> = {
  '/health/live': 'the orchestrator, to decide whether to restart the container',
  '/health/ready': 'the load balancer, to decide whether to send traffic',
  '/metrics': 'the metrics scraper, with its own token',
  '/webhooks/cashfree': 'the payment provider, calling us',
  '/social-accounts/callback/:platform': 'the OAuth provider redirecting a browser, not a fetch',
  '/proof/:id': 'opened as a public page without a login, not fetched by the app',
  '/t/:code/convert': "the brand's own checkout reporting a conversion",
  '/files/:key': 'referenced as a URL in an image or download, not through the API client',

  /*
   * These two render HTML for whoever was sent a signed link — an accountant
   * with no Instilify login, typically. I had them in NO_SURFACE_YET, which
   * was wrong: the app's way in is the pair of endpoints that mint the link,
   * GET /campaigns/:campaignId/agreement and GET /wallet/escrow/:escrowId/receipt,
   * and both are already reachable. A page opened by a recipient is not a gap
   * in the app.
   */
  /*
   * The checkout hand-off. The app fetches the *link* — GET
   * /wallet/escrow/:escrowId/checkout — and then opens this page in a browser
   * tab or the system browser, where Cashfree's own SDK takes over. It is
   * never fetched through the API client, and a bearer token would not reach
   * it if it were.
   */
  '/pay/:escrowId': 'opened in a browser from a signed link; Cashfree’s SDK runs on the page',

  '/agreements/:campaignId': 'opened from a signed, expiring link by whoever it was forwarded to',
  '/receipts/:escrowId': 'opened from a signed, expiring link by whoever it was forwarded to',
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
      .filter((r) => !routePattern(r.path).test(client))
      .filter(
        (r) =>
          !(r.path in NOT_FOR_THE_APP) &&
          !(r.path in SUPERSEDED) &&
          !(r.path in REACHED_DYNAMICALLY) &&
          !(r.path in NO_SURFACE_YET),
      )
      .map((r) => `${r.verb} ${r.path}  (${r.file})`);

    expect(unreachable).toEqual([]);
  });

  it('lists nothing under NOT_FOR_THE_APP that the app turns out to call', () => {
    // The allowlist decays the other way too: a route that gains a caller
    // should stop being described as one nothing calls.
    const stale = Object.keys(NOT_FOR_THE_APP).filter((p) => routePattern(p).test(client));
    expect(stale).toEqual([]);
  });

  it('names an actual server route in every allowlist entry', () => {
    // A route that is renamed or deleted leaves its excuse behind, and the
    // excuse then silently covers nothing.
    const known = new Set(routes.map((r) => r.path));
    const ghosts = [
      ...Object.keys(NOT_FOR_THE_APP),
      ...Object.keys(SUPERSEDED),
      ...Object.keys(REACHED_DYNAMICALLY),
      ...Object.keys(NO_SURFACE_YET),
    ].filter((p) => !known.has(p));
    expect(ghosts).toEqual([]);
  });

  it('has not grown the list of capability with no surface', () => {
    // Nine when this list was written; one now.
    //
    // Six were the content lifecycle — campaign content, publications,
    // licences, renewals, outcomes and featuring — which /content-rights now
    // reaches. Two were never gaps at all: the agreement and receipt pages
    // render HTML for whoever was sent a signed link, and the app's way in is
    // the pair of endpoints that mint those links, both already reachable. I
    // had miscategorised them.
    //
    // The number is asserted rather than described so a second has to be a
    // decision somebody makes on purpose, and so shrinking it is a deliberate
    // edit rather than something that drifts.
    expect(Object.keys(NO_SURFACE_YET)).toHaveLength(1);
  });

  it('lists nothing under NO_SURFACE_YET that has since been built', () => {
    // The direction of travel is entries leaving. One that is reachable and
    // still listed makes the whole list untrustworthy.
    const built = Object.keys(NO_SURFACE_YET).filter((p) => routePattern(p).test(client));
    expect(built).toEqual([]);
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
