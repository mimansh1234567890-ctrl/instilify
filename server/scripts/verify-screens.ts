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

/**
 * Every ungated screen that calls the API, and the path its client requests.
 *
 * Generated from lib/api.ts rather than written by hand: the list drifted
 * behind reality once already, covering 33 screens while 78 were live, which
 * made a clean run mean much less than it looked like it meant.
 *
 * Screens whose first call takes an id are absent — there is nothing to fetch
 * without one, and inventing an id would test the 404 path rather than the
 * feature.
 */
const SCREENS: Array<{
  screen: string;
  path: string;
  role?: 'CREATOR' | 'BRAND';
  /** Written, not read — a GET would 404 and say nothing about the feature. */
  method?: 'POST';
  /** Needs an id this script has no way to invent. */
  needsId?: boolean;
}> = [
  { screen: 'achievements', path: '/gamification/score' },
  { screen: 'agency-billing', path: '/agency/billing' },
  { screen: 'agency-clients', path: '/agency/clients' },
  { screen: 'agency-dashboard', path: '/agency/dashboard' },
  { screen: 'agency-roster', path: '/agency/roster' },
  { screen: 'ai-insights', path: '/analytics/insights' },
  { screen: 'analytics', path: '/analytics/dashboard' },
  { screen: 'audience', path: '/social-accounts' },
  { screen: 'audit-logs', path: '/audit-logs' },
  { screen: 'brand-detail', path: '/brands', needsId: true },
  { screen: 'calendar', path: '/calendar' },
  { screen: 'campaign-analytics', path: '/analytics/campaigns', needsId: true },
  { screen: 'campaign-apply', path: '/campaigns' },
  { screen: 'campaign-detail', path: '/campaigns' },
  { screen: 'campaign-edit', path: '/campaigns' },
  { screen: 'change-password', path: '/auth/change-password', method: 'POST' },
  { screen: 'collab-finder', path: '/discover/collab-suggestions' },
  { screen: 'contact-detail', path: '/crm/contacts' },
  { screen: 'contacts', path: '/crm/contacts' },
  { screen: 'content-library', path: '/content/library' },
  { screen: 'content-performance', path: '/content/performance' },
  { screen: 'content-review', path: '/content/reviews' },
  { screen: 'content-scheduler', path: '/content/schedule' },
  { screen: 'contract-create', path: '/contracts' },
  { screen: 'contract-detail', path: '/contracts' },
  { screen: 'creator-detail', path: '/users', needsId: true },
  { screen: 'creator-performance', path: '/analytics/creator-dashboard' },
  { screen: 'creator-score', path: '/users', needsId: true },
  { screen: 'deal-timeline', path: '/campaigns' },
  { screen: 'deliverable-history', path: '/milestones' },
  { screen: 'disputes', path: '/disputes' },
  { screen: 'documents', path: '/content/documents' },
  { screen: 'escrow', path: '/wallet/escrows' },
  { screen: 'file-browser', path: '/uploads' },
  { screen: 'financial-centre', path: '/financial' },
  { screen: 'follow-up-queue', path: '/crm/follow-ups' },
  { screen: 'forgot-password', path: '/auth/forgot-password', method: 'POST' },
  { screen: 'growth-tracker', path: '/analytics/growth' },
  { screen: 'invoice-detail', path: '/invoices' },
  { screen: 'invoices', path: '/invoices' },
  { screen: 'leaderboard', path: '/discover/leaderboard' },
  { screen: 'leave-review', path: '/campaigns' },
  { screen: 'media-kit-editor', path: '/profile/media-kit' },
  { screen: 'milestone-new', path: '/campaigns' },
  { screen: 'milestone', path: '/campaigns' },
  { screen: 'milestones', path: '/milestones' },
  { screen: 'my-applications', path: '/campaigns/applications/mine' },
  { screen: 'negotiate', path: '/applications', needsId: true },
  { screen: 'outreach-templates', path: '/crm/templates' },
  { screen: 'payment-methods', path: '/wallet/payment-methods' },
  { screen: 'payouts', path: '/wallet/transactions' },
  { screen: 'portfolio', path: '/profile/portfolio' },
  // POST and step-up proofed, so it is skipped here by the same rule as every
  // other mutation. Its real coverage is the e2e test that proves the endpoint
  // refuses without a proof and answers with one.
  { screen: 'privacy-settings', path: '/account/export', method: 'POST' },
  { screen: 'profile-setup', path: '/users/me' },
  { screen: 'proof', path: '/earnings/proofs' },
  { screen: 'proposals', path: '/proposals' },
  { screen: 'rate-card', path: '/profile/rate-card' },
  { screen: 'reports', path: '/reports' },
  { screen: 'resolution', path: '/wallet/escrows' },
  { screen: 'revenue-analytics', path: '/analytics/revenue' },
  { screen: 'reviews', path: '/content/reviews' },
  { screen: 'saved-creators', path: '/saved-creators', role: 'BRAND' },
  { screen: 'saved', path: '/saved' },
  { screen: 'security-settings', path: '/auth/2fa' },
  { screen: 'send-proposal', path: '/campaigns/mine' },
  { screen: 'sessions', path: '/auth/sessions' },
  { screen: 'tags-segments', path: '/crm/tags' },
  { screen: 'tax-center', path: '/tax/summary' },
  { screen: 'tracking-links', path: '/tracking/my-links' },
  { screen: 'two-factor-setup', path: '/auth/2fa/enroll', method: 'POST' },
  { screen: 'withdraw', path: '/wallet/balance' },
  { screen: 'work', path: '/milestones/mine' },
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

  for (const { screen, path, role, method, needsId } of SCREENS) {
    // Skipped rather than failed. Reporting a write endpoint as broken because
    // a GET 404s teaches the reader to ignore red, which is worse than not
    // checking it at all.
    if (needsId || method === 'POST') {
      results.push({
        screen, path, status: -1, authorised: true, empty: false,
        note: needsId ? 'skipped — needs an id' : 'skipped — write endpoint',
      });
      continue;
    }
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
  const checked = results.filter((r) => r.status !== -1);
  let ok = 0;
  for (const r of results) {
    if (r.status === -1) {
      console.log(`  ·  ${r.screen.padEnd(width)}  ${String(r.path).padEnd(34)} ${r.note}`);
      continue;
    }
    const good = r.status === 200 && r.authorised;
    if (good) ok += 1;
    const mark = good ? '✅' : r.status === 200 ? '⚠️ ' : '🔴';
    const state = r.status === 200 ? (r.empty ? 'empty' : 'has data') : `HTTP ${r.status}`;
    console.log(`  ${mark} ${r.screen.padEnd(width)}  ${String(r.path).padEnd(34)} ${state}  ${r.note}`);
  }

  console.log(
    `\n  ${ok}/${checked.length} answer and authorise correctly ` +
      `(${results.length - checked.length} skipped).`,
  );
  console.log('  A pass here is not a working screen — open it and look before enabling a flag.');
  process.exit(ok === checked.length ? 0 : 1);
}

main().catch((err) => {
  console.error('verification could not run:', err.message);
  console.error('Is the server up on', API, '?');
  process.exit(2);
});
