import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A cursor needs a unique sort, or the page boundary is not a place.
 *
 * Prisma's `cursor` + `skip: 1` positions itself by the `orderBy` keys. When
 * those keys tie, the position is ambiguous and the same row can fall on both
 * sides of it. Measured against a real Postgres: twenty rows sharing one
 * `createdAt`, walked four at a time, came back **twenty-three rows** — three
 * of them twice, on every run. Adding `{ id }` as the last key returned exactly
 * twenty, every run.
 *
 * Ties are not exotic here. Rows written by one `createMany`, or by one
 * transaction, share a `createdAt` to the millisecond; `Milestone.sortOrder`
 * ties by design. The lists this reaches include a brand's escrows and a user's
 * own audit log, where a repeated row reads as a second charge or a second
 * action rather than as a pagination artefact.
 *
 * Rows were duplicated rather than dropped in every measurement taken, but
 * which tied row Postgres returns first is a property of the plan, not a
 * promise — so the claim here is only that the order must be total.
 */

const SRC = join(__dirname, '..', '..');

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      return entry === '__tests__' ? [] : tsFiles(full);
    }
    return entry.endsWith('.ts') && !entry.endsWith('.spec.ts') ? [full] : [];
  });
}

/** Every `findMany` that paginates by cursor, with the `orderBy` above it. */
function cursorQueries(): { where: string; orderBy: string }[] {
  const found: { where: string; orderBy: string }[] = [];
  for (const file of tsFiles(SRC)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!line.includes('cursor:') || !line.includes('skip: 1')) return;
      for (let j = i; j > Math.max(-1, i - 14); j--) {
        const m = /orderBy:\s*(.+?),?\s*$/.exec(lines[j]);
        if (!m) continue;
        found.push({
          where: `${file.slice(SRC.length + 1)}:${j + 1}`,
          orderBy: m[1].replace(/,$/, ''),
        });
        return;
      }
      found.push({ where: `${file.slice(SRC.length + 1)}:${i + 1}`, orderBy: '(no orderBy)' });
    });
  }
  return found;
}

describe('cursor pagination', () => {
  it('finds the cursor queries it is meant to be checking', () => {
    // Without this the suite passes by reading nothing, which is the one way a
    // guard like this fails silently.
    expect(cursorQueries().length).toBeGreaterThanOrEqual(15);
  });

  it('orders every one of them by something unique', () => {
    const unstable = cursorQueries()
      .filter((q) => !/\bid:\s*'(asc|desc)'/.test(q.orderBy))
      .map((q) => `${q.where}  ->  orderBy: ${q.orderBy}`);

    expect(unstable).toEqual([]);
  });

  it('breaks the tie in the same direction as the key before it', () => {
    // `{ createdAt: 'desc' }, { id: 'asc' }` is still a total order, but it
    // interleaves tied rows backwards and reads as a mistake.
    const wrongWay = cursorQueries()
      .filter((q) => /\bid:\s*'(asc|desc)'/.test(q.orderBy))
      .filter((q) => {
        const directions = [...q.orderBy.matchAll(/'(asc|desc)'/g)].map((m) => m[1]);
        return directions.length >= 2 && directions.at(-1) !== directions.at(-2);
      })
      .map((q) => `${q.where}  ->  orderBy: ${q.orderBy}`);

    expect(wrongWay).toEqual([]);
  });
});
