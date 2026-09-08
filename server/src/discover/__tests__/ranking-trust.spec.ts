/**
 * What a creator can say about themselves, against what they are ranked on.
 *
 * A marketplace's ordering is a claim to the people reading it. If the fields
 * that decide who appears first are the same fields the appearing party types
 * into a form, the ordering means nothing — the top of the list is whoever was
 * most willing to exaggerate.
 *
 * `totalFollowers` is exactly that today. It sits in `EDITABLE_CREATOR_FIELDS`
 * and `DiscoverService` treats it as authoritative in thirteen places: the
 * default ordering, the follower filter, the leaderboard, similar-creator
 * matching, and a line handed to a model. The schema even carries an index
 * built for that sort.
 *
 * Meanwhile the platform does connect. Five OAuth providers, a sync that calls
 * each platform's own API, and an `AudienceSnapshot` stamped `PLATFORM_API` —
 * which discovery does not look at.
 *
 * This reads the source rather than behaviour because the two lists live in
 * different services and neither exports its own; a runtime test would have to
 * reach into privates and would still not notice a fourteenth call site.
 */
const fs = jest.requireActual<{ readFileSync(p: string, e: string): string }>('fs');

const usersSrc = fs.readFileSync('src/users/users.service.ts', 'utf8');
const discoverSrc = fs.readFileSync('src/discover/discover.service.ts', 'utf8');

/** The profile fields a creator may write about themselves. */
function editableFields(): string[] {
  const block = /EDITABLE_CREATOR_FIELDS\s*=\s*\[([\s\S]*?)\]/.exec(usersSrc);
  if (!block) throw new Error('EDITABLE_CREATOR_FIELDS not found — has it been renamed?');
  const withoutComments = block[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  return [...withoutComments.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/**
 * The profile fields discovery sorts people by.
 *
 * Both spellings, because Prisma takes either and this test is the only thing
 * watching. It read `orderBy: { field:` alone, so the first ordering written as
 * an array — `orderBy: [{ verifiedPro: 'desc' }, { totalFollowers: 'desc' }]`,
 * added for the referral loop — dropped straight out of its view. The suite
 * stayed green while the guard stopped guarding the call site that matters
 * most: the default ordering of the creator search.
 *
 * So the whole `orderBy` clause is captured first, single object or array, and
 * every key inside it is read.
 */
function rankedFields(): string[] {
  const clauses = [...discoverSrc.matchAll(/orderBy:\s*(\[[\s\S]*?\]|\{[\s\S]*?\})/g)].map((m) => m[1]);
  return clauses.flatMap((c) => [...c.matchAll(/(\w+)\s*:/g)].map((m) => m[1]));
}

describe('ranking is not self-serve', () => {
  it('reads both lists', () => {
    expect(editableFields().length).toBeGreaterThan(3);
    expect(rankedFields().length).toBeGreaterThan(0);
  });

  /**
   * The target, reached.
   *
   * This asserted `['totalFollowers']` — written as the current state rather
   * than an ignore list, so that closing it would have to come with shortening
   * the list. Discovery now orders on `verifiedPro` and `verifiedFollowers`,
   * both of which are written by the platform: the badge by `checkAndAward`
   * from a referral that converted on a settled deal, the audience by
   * `SocialSyncService` from `PLATFORM_API` snapshots.
   *
   * `totalFollowers` is still displayed as `audience.selfReported`. It simply
   * no longer decides who a brand sees first.
   */
  it('ranks on nothing a creator can declare about themselves', () => {
    const editable = new Set(editableFields());
    const selfServe = [...new Set(rankedFields())].filter((f) => editable.has(f));

    expect(selfServe).toEqual([]);
  });

  /**
   * The one ranking field that is not self-declared, pinned so it stays that
   * way. `verifiedPro` is written only by `checkAndAward`, from a referral that
   * converted on a settled deal — if it ever became something a creator could
   * set, the search would be selling a claim nobody earned.
   */
  it('ranks on the earned fields, and neither is editable', () => {
    for (const field of ['verifiedPro', 'verifiedFollowers']) {
      expect(rankedFields()).toContain(field);
      expect(editableFields()).not.toContain(field);
    }
  });
});
