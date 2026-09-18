import { aiMatchCacheKey } from '../discover.service';

/**
 * One brand's matches must not be served to another.
 *
 * The key was the brief alone, base64'd and truncated to 50 characters — about
 * the first 37 bytes. `niche` and `maxResults` were not in it at all.
 *
 * The cached value is a list of creator ids and the read re-fetches them
 * through `DISCOVERABLE` and `PRIVACY_SELECT`, so a collision was never a
 * privacy leak. It was the wrong creators, handed to a brand as a match for
 * their campaign — which is the thing this endpoint exists to get right.
 */

/** The shape of the key this replaced, so the tests below can be shown to bite. */
const truncated = (brief: string) =>
  `ai-match:${Buffer.from(brief).toString('base64').slice(0, 50)}`;

describe('the AI match cache key', () => {
  const BRIEF =
    'We are looking for creators to promote our new range of cold-pressed juices across Instagram and YouTube.';

  it('is stable for identical inputs, or it would never cache at all', () => {
    expect(aiMatchCacheKey(BRIEF, 'fitness', 10)).toBe(aiMatchCacheKey(BRIEF, 'fitness', 10));
  });

  it('separates two briefs that begin the same way', () => {
    // Campaign briefs share openings constantly. These differ only after the
    // first 60 characters, which the old key never reached.
    const a = `${BRIEF} We want reels.`;
    const b = `${BRIEF} We want long-form reviews.`;

    // The key this replaced could not tell them apart at all.
    expect(truncated(a)).toBe(truncated(b));
    expect(aiMatchCacheKey(a, undefined, 10)).not.toBe(aiMatchCacheKey(b, undefined, 10));
  });

  it('separates the same brief filtered to different niches', () => {
    expect(aiMatchCacheKey(BRIEF, 'fashion', 10)).not.toBe(aiMatchCacheKey(BRIEF, 'fitness', 10));
  });

  it('separates a niche from no niche', () => {
    expect(aiMatchCacheKey(BRIEF, undefined, 10)).not.toBe(aiMatchCacheKey(BRIEF, 'fashion', 10));
    // An absent niche and an empty one mean the same thing to the query, and
    // so they key the same — stated rather than left to chance.
    expect(aiMatchCacheKey(BRIEF, undefined, 10)).toBe(aiMatchCacheKey(BRIEF, '', 10));
  });

  it('separates different result counts', () => {
    expect(aiMatchCacheKey(BRIEF, 'fitness', 10)).not.toBe(aiMatchCacheKey(BRIEF, 'fitness', 25));
  });

  it('cannot be tricked by moving a character across the boundary', () => {
    // Without a delimiter, ("ab", "c") and ("a", "bc") would hash the same.
    expect(aiMatchCacheKey('ab', 'c', 10)).not.toBe(aiMatchCacheKey('a', 'bc', 10));
  });

  it('is a fixed length however long the brief is', () => {
    const short = aiMatchCacheKey('x', undefined, 10);
    const long = aiMatchCacheKey('x'.repeat(50_000), undefined, 10);
    expect(short.length).toBe(long.length);
    // Nothing is truncated, so two enormous briefs still differ.
    expect(long).not.toBe(aiMatchCacheKey('y'.repeat(50_000), undefined, 10));
  });
});
