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

/**
 * Every `findMany` that paginates by OFFSET, with the `orderBy` beside it.
 *
 * The same rule, on the queries the guard above never looked at. A `skip` that
 * is an offset needs a unique sort just as much as a cursor does: with ties,
 * Postgres may order them differently between two queries, so a row can land on
 * two pages or on none.
 *
 * `createdAt` sounds unique and is not. `now()` in Postgres returns the
 * **transaction's** start time, so every row written in one transaction shares
 * a timestamp — an escrow release writes several `Transaction` rows at once,
 * and a notification fan-out writes many. Those are the normal case for exactly
 * the lists these queries page through, not a rare accident.
 *
 * `skip: 1` is excluded: that is the cursor form, which `cursorQueries` has.
 */
function offsetQueries(): { where: string; orderBy: string }[] {
  const found: { where: string; orderBy: string }[] = [];
  for (const file of tsFiles(SRC)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/\bskip:\s*(?!1\b)/.test(line)) return;
      const window = lines.slice(Math.max(0, i - 12), i + 4).join('\n');
      if (window.includes('cursor:')) return;
      if (!window.includes('.findMany(')) return;

      const m = /orderBy:\s*(.+?),?\s*$/m.exec(window);
      found.push({
        where: `${file.slice(SRC.length + 1)}:${i + 1}`,
        orderBy: m ? m[1].replace(/,$/, '') : '(no orderBy)',
      });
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

describe('offset pagination', () => {
  it('finds the offset queries it is meant to be checking', () => {
    expect(offsetQueries().length).toBeGreaterThanOrEqual(3);
  });

  it('orders every one of them by something unique too', () => {
    // An offset page is a place only if the sort is total. Without a unique
    // key the boundary moves, and the rows either side of it move with it.
    const unstable = offsetQueries()
      .filter((q) => !/\bid:\s*'(asc|desc)'/.test(q.orderBy))
      .map((q) => `${q.where}  ->  orderBy: ${q.orderBy}`);

    expect(unstable).toEqual([]);
  });
});
