import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..', '..', '..');
const WEB = join(ROOT, 'web', 'src');
const read = (p: string) => readFileSync(join(WEB, p), 'utf8');

/**
 * The marketing copy and the deploy blueprint, checked against the code.
 *
 * These live under server/ because it is the only project whose test runner has
 * Node types configured, and every assertion here reads a file from disk. They
 * were briefly at the repository root, where jest transpiled them happily and
 * `tsc` could not resolve `fs`, `path` or `__dirname` — green locally, red in
 * CI's type-check step.
 *
 * The marketing copy, checked against what the product can actually do.
 *
 * These are regressions, not style rules. Each was live on the site: the
 * how-it-works steps told people to download from the App Store while
 * `PUBLISHED` was false and the rest of the same page said "coming soon", and
 * promised "verified metrics" on a page whose own FAQ says audience figures are
 * self-reported — which they are, because no social integration exists to
 * verify them.
 *
 * It lives here rather than in web/ because web/ has no test runner, and adding
 * one to assert three strings would be a larger change than the fix.
 */
describe('public claims', () => {
  const page = read('app/page.tsx');
  const published = /export const PUBLISHED = true/.test(read('lib/site.ts'));

  it('does not assert store availability while PUBLISHED is false', () => {
    if (published) return;

    const lines = page.split('\n');
    const unguarded = lines.filter((line, i) => {
      if (!/App Store or Play Store|available on the App Store/.test(line)) return false;
      // The guard is a ternary that usually opens a line or two above the
      // string it selects, so a same-line check would report honest copy.
      return !lines.slice(Math.max(0, i - 3), i + 1).some((l) => l.includes('PUBLISHED'));
    });

    expect(unguarded).toEqual([]);
  });

  /**
   * The specific sentence that claimed the Media Kit is built from verified
   * metrics. Asserted as a whole phrase rather than by matching the word
   * "verified", because the surrounding copy legitimately uses it to say
   * verification is *not* shipped.
   */
  it('does not claim the Media Kit carries verified metrics', () => {
    expect(page).not.toMatch(/Media Kit with verified/i);
  });

  it('has no navigation pointing at sections that do not exist', () => {
    const anchors = [...page.matchAll(/href="#([a-z-]+)"/g)].map((m) => m[1]);
    for (const anchor of anchors) {
      expect(page).toContain(`id="${anchor}"`);
    }
  });
});

/**
 * The Render blueprint, checked against the code that has to boot from it.
 *
 * The previous version declared CASHFREE_APP_ID and CASHFREE_SECRET_KEY —
 * neither of which the code reads — alongside a STRIPE_SECRET_KEY for a
 * provider this product does not use, and provisioned Render's own Postgres,
 * which has no PITR. A deploy from it would have failed at boot on the missing
 * Cashfree variables, and succeeded at putting production on the wrong database.
 */
describe('render blueprint', () => {
  const raw = readFileSync(join(ROOT, 'render.yaml'), 'utf8');
  /**
   * Comments stripped before asserting.
   *
   * The header explains which variables were removed and why, so a check
   * against the whole file matches the explanation and reports the fix as the
   * bug.
   */
  const yaml = raw
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');
  const provider = readFileSync(
    join(ROOT, 'server', 'src', 'payments', 'cashfree.provider.ts'),
    'utf8',
  );

  it('names the payment variables the code reads', () => {
    for (const key of ['CASHFREE_CLIENT_ID', 'CASHFREE_CLIENT_SECRET']) {
      expect(provider).toContain(key);
      expect(yaml).toContain(key);
    }
    expect(yaml).not.toContain('CASHFREE_APP_ID');
    expect(yaml).not.toContain('CASHFREE_SECRET_KEY');
  });

  it('does not reference a payment provider the product does not use', () => {
    expect(yaml).not.toMatch(/STRIPE/i);
  });

  it('carries no secret literals', () => {
    // Every secret is `sync: false`, so Render prompts and stores it outside
    // the repository.
    expect(yaml).not.toMatch(/sk_(test|live)_/);
    expect(yaml).not.toMatch(/value: "(sk-|cashfree_)/);
  });

  it('sets the direct database URL that prisma requires for migrations', () => {
    const schema = readFileSync(
      join(ROOT, 'server', 'prisma', 'schema.prisma'),
      'utf8',
    );
    // `env()` has no fallback: unset means P1012 at migrate time, not a default.
    expect(schema).toContain('directUrl  = env("DIRECT_DATABASE_URL")');
    expect(yaml).toContain('DIRECT_DATABASE_URL');
  });

  it('does not provision a database alongside the documented Supabase one', () => {
    expect(yaml).not.toMatch(/type: psql/);
  });
});
