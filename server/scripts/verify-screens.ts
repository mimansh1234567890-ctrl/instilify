/**
 * Does each gated screen's endpoint actually work?
 *
 * ── Why this exists ────────────────────────────────────────────────────
 *
 * Reading imports told us 33 screens "had a backend". Running them found six
 * that answered 404 because a parameterised route sat above them, and two more
 * whose client asked for a path nobody serves. A matching path is not a working
 * feature, and the only way to know the difference is to call the thing.
 *
 * So this calls every one, with a real token, and reports what came back. It
 * makes no judgement about whether a feature is *good* — only whether it
 * answers.
 *
 * ── What a pass means, and does not ────────────────────────────────────
 *
 * A pass means: the route exists, it authorises correctly, and it returns a
 * shape rather than an error. It does NOT mean the screen renders it, or that
 * the data is meaningful. Enable a flag on this evidence plus a look at the
 * screen — never on this alone.
 */
const API = process.env.VERIFY_API ?? 'http://localhost:3001/api';

/** Every gated screen that calls the API, and the path its client requests. */
const SCREENS: Array<{ screen: string; path: string; role?: 'CREATOR' | 'BRAND' }> = [
  { screen: 'achievements', path: '/gamification/score' },
  { screen: 'ai-insights', path: '/analytics/insights' },
  { screen: 'calendar', path: '/calendar' },
  { screen: 'contacts', path: '/crm/contacts' },
  { screen: 'contact-detail', path: '/crm/contacts' },
  { screen: 'content-library', path: '/content/library' },
  { screen: 'content-performance', path: '/content/performance' },
  { screen: 'content-scheduler', path: '/content/schedule' },
  { screen: 'documents', path: '/content/documents' },
  { screen: 'file-browser', path: '/uploads' },
  { screen: 'growth-tracker', path: '/analytics/growth' },
  { screen: 'milestones', path: '/milestones' },
  { screen: 'payment-methods', path: '/wallet/payment-methods' },
  { screen: 'portfolio', path: '/profile/portfolio' },
  { screen: 'reports', path: '/reports' },
  { screen: 'revenue-analytics', path: '/analytics/revenue' },
  { screen: 'reviews', path: '/content/reviews' },
  { screen: 'saved', path: '/saved' },
  { screen: 'tax-center', path: '/tax/summary?year=2026' },
  // ── 7 newly-wired screens ──────────────────────────────
  { screen: 'leaderboard', path: '/discover/leaderboard?category=earnings' },
  { screen: 'audience', path: '/social-accounts' },
  { screen: 'team', path: '/teams', role: 'BRAND' },
  { screen: 'campaign-analytics', path: '/analytics/campaigns/test-verify' },
  { screen: 'invoice-create', path: '/invoices' },
  { screen: 'contract-create', path: '/contracts' },
  // ── 8 more screens with live backends ──────────────────
  { screen: 'collab-finder', path: '/discover/collab-suggestions' },
  { screen: 'follow-up-queue', path: '/crm/follow-ups' },
  { screen: 'media-kit-editor', path: '/profile/media-kit' },
  { screen: 'outreach-templates', path: '/crm/templates' },
  { screen: 'proposals', path: '/proposals' },
  { screen: 'rate-card', path: '/profile/rate-card' },
  { screen: 'tags-segments', path: '/crm/tags' },
  { screen: 'contracts-list', path: '/contracts' },
];

type Result = {
  screen: string;
  path: string;
  status: number;
  authorised: boolean;
  empty: boolean;
  note: string;
};

async function register(role: 'CREATOR' | 'BRAND') {
  const email = `verify-${role.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@instilify.com`;
  const res = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Verify', email, password: 'password123', role }),
  });
  if (!res.ok) throw new Error(`register failed: ${res.status}`);
  return ((await res.json()) as { accessToken: string }).accessToken;
}

/** Empty is not failure — a fresh account has no data. It is worth reporting. */
function looksEmpty(body: unknown): boolean {
  if (Array.isArray(body)) return body.length === 0;
  if (body && typeof body === 'object') {
    const arrays = Object.values(body).filter(Array.isArray) as unknown[][];
    if (arrays.length) return arrays.every((a) => a.length === 0);
  }
  return false;
}

async function main() {
  const creatorToken = await register('CREATOR');
  const brandToken = await register('BRAND');
  const results: Result[] = [];

  for (const { screen, path, role } of SCREENS) {
    const token = role === 'BRAND' ? brandToken : creatorToken;
    let status = 0;
    let body: unknown = null;
    try {
      const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
      status = res.status;
      body = await res.json().catch(() => null);
    } catch (err) {
      results.push({
        screen, path, status: 0, authorised: false, empty: false,
        note: `unreachable: ${(err as Error).message}`,
      });
      continue;
    }

    // The check that matters as much as the 200: does it refuse without a
    // session? An endpoint that answers anyone is not a feature, it is a leak.
    const anon = await fetch(`${API}${path}`);
    const authorised = anon.status === 401 || anon.status === 403;

    results.push({
      screen, path, status,
      authorised,
      empty: looksEmpty(body),
      note: status === 200
        ? (authorised ? '' : 'ANSWERS WITHOUT A TOKEN')
        : JSON.stringify(body).slice(0, 60),
    });
  }

  const width = Math.max(...results.map((r) => r.screen.length));
  let ok = 0;
  for (const r of results) {
    const good = r.status === 200 && r.authorised;
    if (good) ok += 1;
    const mark = good ? '✅' : r.status === 200 ? '⚠️ ' : '🔴';
    const state = r.status === 200 ? (r.empty ? 'empty' : 'has data') : `HTTP ${r.status}`;
    console.log(`  ${mark} ${r.screen.padEnd(width)}  ${String(r.path).padEnd(34)} ${state}  ${r.note}`);
  }

  console.log(`\n  ${ok}/${results.length} answer and authorise correctly.`);
  console.log('  A pass here is not a working screen — open it and look before enabling a flag.');
  process.exit(ok === results.length ? 0 : 1);
}

main().catch((err) => {
  console.error('verification could not run:', err.message);
  console.error('Is the server up on', API, '?');
  process.exit(2);
});
