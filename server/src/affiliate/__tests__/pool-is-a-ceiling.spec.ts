import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * The affiliate pool is a ceiling, and nothing may say it is money held.
 *
 * It was called `fundedPoolMinor` first, and the service comment said "a
 * creator is only ever told they are owed money the brand has actually
 * funded". Nothing funded it. An affiliate pool has no named creator to open
 * an escrow against, so it cannot be pre-funded without ledger work — the
 * name and the sentence were both claims about behaviour that did not exist.
 *
 * That is the same defect this codebase keeps removing from screens, so it
 * gets the same treatment: a test that fails if the claim comes back.
 */

const ROOT = join(__dirname, '..', '..', '..', '..');

const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

/** Files that talk about the pool to a person or define it. */
const SURFACES = [
  'server/prisma/schema.prisma',
  'server/src/affiliate/affiliate.service.ts',
  'app/affiliate-terms.tsx',
];

describe('the affiliate pool', () => {
  it('is not named as though it were funded', () => {
    for (const rel of SURFACES) {
      const src = read(rel);
      // The old name, anywhere it could be read as current — the one mention
      // that is allowed is the comment explaining why it is gone.
      const uses = src
        .split('\n')
        .map((line, i) => ({ line: line.trim(), n: i + 1 }))
        .filter(({ line }) => line.includes('fundedPoolMinor'))
        .filter(({ line }) => !/^[*/]|^\/\//.test(line));
      expect({ file: rel, uses }).toEqual({ file: rel, uses: [] });
    }
  });

  it('is described as a ceiling wherever a brand reads it', () => {
    const screen = read('app/affiliate-terms.tsx');
    // Not "there is some word like ceiling somewhere": the sentence that tells
    // a brand the money is not set aside has to be on the screen.
    expect(screen).toMatch(/ceiling, not money set aside/i);
  });

  it('does not tell a creator the money has been funded', () => {
    const service = read('server/src/affiliate/affiliate.service.ts');
    expect(service).not.toMatch(/money the brand has actually funded/i);
    expect(service).toMatch(/CEILING, not money held/);
  });

  it('still stops accruals at the ceiling, which is the whole point of it', () => {
    // The rename must not have quietly turned the cap into decoration. This is
    // the behaviour the name was describing badly, and it has to survive.
    const service = read('server/src/affiliate/affiliate.service.ts');
    expect(service).toMatch(/accrualFor\(/);
    expect(service).toMatch(/committedPoolMinor/);
  });
});
