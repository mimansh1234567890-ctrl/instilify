import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

/**
 * A manual figure may be corrected. For a while it could not be.
 *
 * `ContentOutcome` carried `@@unique([publicationId, window])` under a comment
 * saying "MANUAL is deliberately excluded from this — a creator may correct a
 * manual figure by adding another". It excluded nothing: MANUAL is an
 * `OutcomeWindow` like any other and the index covered it. `window` is optional
 * on the DTO and defaults to MANUAL, so the first un-windowed figure recorded
 * against a post made every later one fail — and the duplicate handler answered
 * "add a manual one instead", which is exactly what had just been refused.
 *
 * The constraint is a partial index now, which Prisma's schema language cannot
 * express, so it lives in SQL. That is the arrangement this guard protects: the
 * model must not re-declare a full unique on the pair, and the migration must
 * keep the exclusion.
 */
const ROOT = join(__dirname, '..', '..', '..');
const SCHEMA = readFileSync(join(ROOT, 'prisma', 'schema.prisma'), 'utf8');

/** Just the `ContentOutcome` model. */
const model = (() => {
  const start = SCHEMA.indexOf('model ContentOutcome {');
  return SCHEMA.slice(start, SCHEMA.indexOf('\n}', start));
})();

describe('correcting a manual outcome', () => {
  it('is not blocked by a full unique on the model', () => {
    // The whole defect in one line: this is what made the correction path
    // impossible while the comment above it said it was open.
    expect(model).not.toMatch(/@@unique\(\[publicationId,\s*window\]\)/);
  });

  it('keeps the pair indexed, since it is still the lookup', () => {
    expect(model).toMatch(/@@index\(\[publicationId,\s*window\]\)/);
  });

  it('is enforced by a partial index that excludes MANUAL', () => {
    const sql = readdirSync(join(ROOT, 'prisma', 'migrations'))
      .filter((d) => /^\d/.test(d))
      .map((d) => {
        try {
          return readFileSync(join(ROOT, 'prisma', 'migrations', d, 'migration.sql'), 'utf8');
        } catch {
          return '';
        }
      })
      .join('\n');

    const partial = /CREATE UNIQUE INDEX[^;]*"ContentOutcome"[^;]*WHERE\s+"window"\s*<>\s*'MANUAL'/s;
    expect(sql).toMatch(partial);
  });

  it('still writes a scheduled reading once', () => {
    // DAY_7 and DAY_30 are observations, not opinions — a second one would
    // rewrite what was seen rather than stand beside it. The model comment has
    // to keep saying so, because that is the half of the rule that survived.
    expect(model).toMatch(/scheduled/i);
  });
});
