import { existsSync, readdirSync, readFileSync } from 'fs';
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

/**
 * The backup path, checked as configuration rather than behaviour.
 *
 * backup.sh was correct and nothing ran it, so the recovery position was
 * whatever somebody last did by hand. It also wrote only to local disk, which
 * survives a bad migration and nothing else — not the disk, not the host, not
 * the account.
 *
 * Asserted here because the alternative is executing pg_dump against a real
 * database and an object store, which is an integration test needing
 * credentials this repository does not have.
 */
describe('backups', () => {
  const script = readFileSync(join(ROOT, 'server', 'scripts', 'backup.sh'), 'utf8');
  const blueprint = readFileSync(join(ROOT, 'render.yaml'), 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');

  it('is scheduled by something', () => {
    expect(blueprint).toMatch(/type: cron/);
    expect(blueprint).toMatch(/backup\.sh/);
    // A schedule that is not a real cron expression is a job that never fires.
    expect(blueprint).toMatch(/schedule: "[\d*/, -]+ [\d*/, -]+ [\d*/, -]+ [\d*/, -]+ [\d*/, -]+"/);
  });

  it('replicates the dump off the machine', () => {
    expect(script).toContain('BACKUP_S3_BUCKET');
    expect(script).toMatch(/aws s3 cp/);
    for (const key of ['BACKUP_S3_BUCKET', 'BACKUP_S3_ACCESS_KEY_ID', 'BACKUP_S3_SECRET_ACCESS_KEY']) {
      expect(blueprint).toContain(key);
    }
  });

  /**
   * `set -euo pipefail` is what makes a failed upload fail the run. Without it
   * the script would report success having written only to local disk, which is
   * worse than no backup because it gets counted as one.
   */
  it('fails the run rather than reporting a backup it did not replicate', () => {
    expect(script).toContain('set -euo pipefail');
    expect(script).toMatch(/aws CLI is not installed[\s\S]{0,40}exit 1/);
  });

  it('still proves each dump is readable', () => {
    // The check that was already there and must not be lost in the rewrite.
    expect(script).toMatch(/pg_restore --list/);
  });

  it('does not carry backup credentials in the repository', () => {
    expect(blueprint).not.toMatch(/BACKUP_S3_SECRET_ACCESS_KEY\s*\n\s*value:/);
  });
});

/**
 * Cross-references in the operational docs, checked against the filesystem.
 *
 * `database-migrations.md` pointed at `production-backup.md`, which does not
 * exist, and used it to assert that no backup mechanism existed — gating every
 * destructive migration on a condition that had already been met, through a
 * file the reader could not open. A dangling link in a runbook is not a typo:
 * it is a step somebody cannot take while believing they must.
 */
describe('operational docs', () => {
  const DOCS = join(ROOT, 'docs');

/**
 * The documents that describe the system as it is now, and are therefore held
 * against it.
 *
 * Deliberately a list rather than every file under `docs/`. Some of these
 * documents are dated snapshots — `EXISTING_SYSTEM_AUDIT.md` opens with "45
 * endpoints · 3 migrations", which was true when it was written and is the
 * point of it; `launch-readiness.json` records a measurement with its own
 * correction note. Holding a historical record against today's codebase would
 * force someone to falsify it to get the build green, which is the opposite of
 * what these tests are for.
 */
const CURRENT_STATE_DOCS = [
  'BACKEND_READINESS_AUDIT.md',
  'PRODUCTION_READINESS_MATRIX.md',
  'CASHFREE_SANDBOX_VERIFICATION.md',
  'database-migrations.md',
];

  const docFiles = () =>
    readdirSync(DOCS).filter((f) => f.endsWith('.md'));

  it('never links to a document that does not exist', () => {
    const missing: string[] = [];

    for (const file of docFiles()) {
      const body = readFileSync(join(DOCS, file), 'utf8');
      // Backticked references to sibling markdown files, which is how this
      // repository's runbooks cite each other.
      for (const [, name] of body.matchAll(/`([A-Za-z0-9._-]+\.md)`/g)) {
        if (!existsSync(join(DOCS, name)) && !existsSync(join(ROOT, name))) {
          missing.push(`${file} -> ${name}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  /**
   * The count is load-bearing: the destructive-migration table below it claims
   * to classify all of them, and a stale number means the table is silently
   * incomplete.
   */
  it('states the real number of migrations', () => {
    const doc = readFileSync(join(DOCS, 'database-migrations.md'), 'utf8');
    const actual = readdirSync(join(ROOT, 'server', 'prisma', 'migrations'))
      .filter((d) => /^\d/.test(d)).length;

    expect(doc).toContain(`There are ${actual} migrations.`);

    /*
     * And anywhere else that states it. The readiness matrix said 46 while this
     * file said 50, because the guard only ever read this file — the number was
     * pinned in the one place somebody had already thought about.
     */
    for (const file of CURRENT_STATE_DOCS) {
      const other = readFileSync(join(DOCS, file), 'utf8');
      for (const [claim, n] of other.matchAll(/\b(\d+) migrations\b/g)) {
        expect(`${file}: ${claim}`).toBe(`${file}: ${claim.replace(n, String(actual))}`);
      }
    }
  });

  /**
   * The readiness audit calls the nightly sweep "the strongest single piece of
   * production hygiene in the repository" and then states how many invariants
   * it runs. It said twenty-one; the detector emits eighteen, and
   * `GET /reconciliation` publishes that number to anyone who asks — so the
   * document contradicted a public endpoint it was citing as evidence.
   *
   * The registry is already held against the detector by
   * `integrity/__tests__/reconciliation.spec`. This is the other half: the
   * count a person reads is held against the registry, so the three of them
   * cannot drift apart in the direction nobody checks.
   */
  it('states the real number of integrity invariants', () => {
    const source = readFileSync(
      join(ROOT, 'server', 'src', 'integrity', 'money-invariants.ts'),
      'utf8',
    );
    const registry = source.slice(
      source.indexOf('export const INVARIANTS'),
      source.indexOf('} as const;'),
    );
    const actual = (registry.match(/'[a-z-]+':/g) ?? []).length;
    expect(actual).toBeGreaterThan(0);

    for (const file of CURRENT_STATE_DOCS) {
      const doc = readFileSync(join(DOCS, file), 'utf8');
      for (const [claim, n] of doc.matchAll(/\b(\d+) (?:integrity checks|invariants)\b/g)) {
        expect(`${file}: ${claim}`).toBe(`${file}: ${claim.replace(n, String(actual))}`);
      }
    }
  });

  /**
   * And the number in the source comments, which drifted furthest of all.
   *
   * `task-registry.ts` said eleven for long enough that a spec copied the
   * sentence. Spelled-out numbers are invisible to a check like this one, so
   * both now use digits — a comment nobody can verify is worth less than one
   * that fails the build.
   */
  it('states it the same way in the source', () => {
    const source = readFileSync(
      join(ROOT, 'server', 'src', 'integrity', 'money-invariants.ts'),
      'utf8',
    );
    const registry = source.slice(
      source.indexOf('export const INVARIANTS'),
      source.indexOf('} as const;'),
    );
    const actual = (registry.match(/'[a-z-]+':/g) ?? []).length;

    for (const file of [
      join('scheduler', 'task-registry.ts'),
      join('scheduler', '__tests__', 'task-handlers.service.spec.ts'),
    ]) {
      const text = readFileSync(join(ROOT, 'server', 'src', file), 'utf8');
      for (const [claim, n] of text.matchAll(/\b(\d+) money invariants\b/g)) {
        expect(`${file}: ${claim}`).toBe(`${file}: ${claim.replace(n, String(actual))}`);
      }
    }
  });

  it('does not claim the backup mechanism is absent', () => {
    const doc = readFileSync(join(DOCS, 'database-migrations.md'), 'utf8');
    // Present tense only: the sentence explaining that this used to be claimed
    // is deliberately allowed.
    expect(doc).not.toMatch(/currently reports that no backup mechanism\s+exists/);
  });
});
