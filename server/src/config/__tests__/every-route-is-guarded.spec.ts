import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/**
 * Authentication is opt-in in this application, so it is pinned here.
 *
 * `app.module.ts` registers exactly one global guard — the throttler. There is
 * no global `JwtAuthGuard`, so a controller is unauthenticated until somebody
 * writes `@UseGuards(JwtAuthGuard)` on it, and a new controller that forgets is
 * simply open. Nothing in the type system, the linter or the existing tests
 * would say a word.
 *
 * Making the guard global instead would change the failure in the other
 * direction — every genuinely public route would need a decorator, and
 * forgetting *that* breaks a live page rather than exposing one. Both designs
 * need a list. This is the list.
 *
 * A route reaches PUBLIC only with a reason, and the reason has to be about who
 * is allowed to call it, not about what it does. Adding a line here is the
 * moment to ask whether the route really is meant for the open internet — which
 * is the entire point of having to add one.
 */

const SRC = join(__dirname, '..', '..');

/** `verb path` → why it carries no JWT guard. */
const PUBLIC: Record<string, string> = {
  // ── Getting a token in the first place ───────────────────────────────
  // A caller with a token does not need these, and a caller without one
  // cannot pass a guard. Each is rate-limited in its own controller.
  'POST /auth/register': 'no account yet',
  'POST /auth/login': 'no token yet',
  'POST /auth/google': 'no token yet',
  'POST /auth/refresh': 'the refresh token is the credential',
  'POST /auth/logout': 'revokes a refresh token that may already be expired',
  'POST /auth/magic-link': 'no token yet',
  'POST /auth/magic-link/consume': 'the emailed token is the credential',
  'POST /auth/forgot-password': 'locked out by definition',
  'POST /auth/verify-otp': 'the OTP is the credential',
  'POST /auth/reset-password': 'the reset token is the credential',
  'POST /auth/2fa/complete': 'the half-authenticated challenge token is the credential',
  'POST /auth/passkeys/login/start': 'no token yet',
  'POST /auth/passkeys/login/finish': 'the passkey assertion is the credential',

  // ── Signed links: the signature is the credential ────────────────────
  // Each is opened by somebody who may have no account at all — an
  // arbitrator, an accountant, a brand's finance team — and each verifies an
  // HMAC with an expiry before it reads anything.
  'GET /disputes/:id/pack': 'signed link, expires',
  'GET /pay/:escrowId': 'signed link, expires',
  'GET /receipts/:escrowId': 'signed link, expires',
  'GET /agreements/:campaignId': 'signed link, expires',
  'GET /files/:key': 'signed link, expires; a bearer token cannot ride on an <img src>',

  // ── Provider callbacks: the HMAC is the credential ───────────────────
  // A payment provider has no Instilify account. Both verify a signature over
  // the raw body before the body is trusted for anything.
  'POST /webhooks/cashfree': 'HMAC over the raw body',
  'POST /commerce/shopify/webhook': 'HMAC over the raw body, per store',

  // ── Published on purpose ─────────────────────────────────────────────
  'GET /reconciliation': 'the proof is worthless if you need an account to read it',
  'GET /verify/:code': 'an earnings proof is meant to be checkable by whoever was sent it',
  'GET /proof/:id': 'the same proof, addressed by id rather than by code',
  'GET /c/:handle': 'a public creator page',

  // ── Infrastructure ───────────────────────────────────────────────────
  'GET /health/live': 'a load balancer has no account',
  'GET /health/ready': 'a deployment probe has no account either',
  'GET /metrics': 'guarded by METRICS_TOKEN inside the controller, not by a JWT',

  // ── Tracking: the code is the identifier, and the caller is a buyer ──
  'GET /t/:code': 'a shopper following a creator link is not signed in to us',
  'POST /t/:code/convert': "the brand's own site reports the sale; it holds no user token",
};

type Route = { verb: string; path: string; guards: string; file: string };

function controllers(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...controllers(full));
    else if (entry.endsWith('.controller.ts')) out.push(full);
  }
  return out;
}

/** The decorator and comment block immediately above a line. */
function decoratorsAbove(lines: string[], at: number): string {
  const block: string[] = [];
  for (let k = at - 1; k >= 0; k--) {
    const s = lines[k].trim();
    if (s === '') break;
    if (!(s.startsWith('@') || s.startsWith('*') || s.startsWith('/*') || s.startsWith('//'))) break;
    block.push(s);
  }
  return block.join('\n');
}

const VERB = /^\s*@(Get|Post|Put|Patch|Delete|All)\(/;

/**
 * Every route the application declares, with the guards that cover it.
 *
 * Read from the source rather than from the Nest container: a test that boots
 * the application to ask this question would need a database, and the question
 * is answerable from the text. It also means the failure names a file and a
 * line, which is what somebody who has just added a controller needs.
 */
function routes(): Route[] {
  const found: Route[] = [];

  for (const file of controllers(SRC)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    const classLines = lines
      .map((l, i) => ({ i, m: /^(?:export )?class (\w+)/.exec(l) }))
      .filter((x) => x.m !== null);

    classLines.forEach((cls, idx) => {
      const head = decoratorsAbove(lines, cls.i);
      if (!head.includes('@Controller(')) return;

      const baseMatch = /@Controller\(\s*'([^']*)'/.exec(head);
      const base = baseMatch ? baseMatch[1] : '';
      const classGuards = (head.match(/@UseGuards\(([^)]*)\)/g) ?? []).join(' ');
      const end = idx + 1 < classLines.length ? classLines[idx + 1].i : lines.length;

      for (let i = cls.i; i < end; i++) {
        const verb = VERB.exec(lines[i]);
        if (!verb) continue;

        const pathMatch = /^\s*@\w+\(\s*'([^']*)'/.exec(lines[i]);
        const path = pathMatch ? pathMatch[1] : '';

        // Decorators sit above and below the verb in this codebase; both count.
        let below = '';
        for (let k = i + 1; k < end; k++) {
          const s = lines[k].trim();
          if (!(s.startsWith('@') || s.startsWith('//'))) break;
          below += s + '\n';
        }
        const own = decoratorsAbove(lines, i) + '\n' + below;
        const guards = classGuards + ' ' + (own.match(/@UseGuards\(([^)]*)\)/g) ?? []).join(' ');

        const segments = [base.replace(/^\/|\/$/g, ''), path.replace(/^\/|\/$/g, '')].filter(Boolean);
        found.push({
          verb: verb[1] === 'All' ? 'ALL' : verb[1].toUpperCase(),
          path: '/' + segments.join('/'),
          guards: guards.replace(/\s+/g, ' ').trim(),
          file: file.slice(file.indexOf('/src/') + 1),
        });
      }
    });
  }

  return found;
}

describe('every route is either authenticated or listed', () => {
  const all = routes();

  it('found the routes at all, so a silent parse failure cannot pass this file', () => {
    // A parser that quietly matched nothing would make every assertion below
    // vacuously true. These two are the shape of the answer, not the answer.
    expect(all.length).toBeGreaterThan(300);
    expect(all.filter((r) => r.guards.includes('JwtAuthGuard')).length).toBeGreaterThan(280);
  });

  it('leaves no route unauthenticated without a reason', () => {
    const open = all
      .filter((r) => !r.guards.includes('JwtAuthGuard'))
      .map((r) => `${r.verb} ${r.path}`)
      .filter((key) => !(key in PUBLIC));

    // If this fails on a route you just added: either give it
    // `@UseGuards(JwtAuthGuard)`, or add it to PUBLIC above with the reason it
    // is safe to call without an account.
    expect([...new Set(open)].sort()).toEqual([]);
  });

  it('keeps the list honest, so a deleted route cannot sit here forever', () => {
    const open = new Set(
      all.filter((r) => !r.guards.includes('JwtAuthGuard')).map((r) => `${r.verb} ${r.path}`),
    );
    const stale = Object.keys(PUBLIC).filter((key) => !open.has(key));

    // A route that has since been guarded, renamed or removed leaves a line
    // here claiming something is public when it is not — which is worse than
    // no list, because it is a list people trust.
    expect(stale.sort()).toEqual([]);
  });

  it('gives every public route a reason rather than a bare entry', () => {
    const unexplained = Object.entries(PUBLIC)
      .filter(([, why]) => why.trim().length < 10)
      .map(([key]) => key);
    expect(unexplained).toEqual([]);
  });

  /**
   * The two that are public but are not open.
   *
   * `/metrics` and the webhook routes carry a credential the JWT guard knows
   * nothing about. Asserting it here means removing that check shows up as an
   * authentication failure rather than as a passing test.
   */
  it('still checks a credential on the public routes that carry one', () => {
    const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

    expect(read('observability/metrics.controller.ts')).toMatch(/METRICS_TOKEN/);
    expect(read('payments/webhooks.controller.ts')).toMatch(/verifyWebhook|signature/);
    expect(read('commerce/commerce.controller.ts')).toMatch(/UnverifiedDelivery|signature/);
    expect(read('uploads/files.controller.ts')).toMatch(/verify\(/);
  });
});
