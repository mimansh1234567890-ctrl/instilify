/**
 * What a brand may do with a creator's content, said in words.
 *
 * The scope is the axis that changes what a deal is worth: organic posting
 * and a paid-ads buyout are different products at different prices, and a
 * brand that boosts a post it only had organic rights to has taken something
 * it did not buy. So the difference has to be legible on screen, not encoded
 * in a word the reader has to already know.
 *
 * Kept out of the screen because a licence that reads as live when it has
 * expired is the expensive failure here — an ad still running on rights that
 * ended is the dispute this model exists to prevent.
 */

export type LicenceScope = 'ORGANIC' | 'BOOST' | 'WHITELIST' | 'BUYOUT';

export type Licence = {
  id: string;
  scope: LicenceScope;
  territory: string;
  durationDays: number | null;
  startsAt: string | null;
  expiresAt: string | null;
  exclusivityDays: number | null;
  exclusivityScope: string;
  renewable: boolean;
  renewedFromId: string | null;
};

/** What each scope actually permits, in the terms a person negotiates in. */
export const SCOPE_MEANS: Record<LicenceScope, { label: string; means: string }> = {
  ORGANIC: {
    label: 'Organic only',
    means: 'The brand may reshare the post. No money behind it, no ads.',
  },
  BOOST: {
    label: 'Paid boost',
    means: 'The brand may put ad spend behind the post as it stands, from their own account.',
  },
  WHITELIST: {
    label: 'Advertiser access',
    means:
      'The brand may run ads from the creator’s own handle. Viewers see the creator’s name, not the brand’s.',
  },
  BUYOUT: {
    label: 'Full buyout',
    means: 'The brand may use the content anywhere, including cutting it into other ads.',
  },
};

export type LicenceState =
  | { state: 'not-started'; because: string }
  | { state: 'live'; endsOn: Date | null; daysLeft: number | null }
  | { state: 'expired'; endedOn: Date };

/**
 * Whether these rights are in force right now.
 *
 * Three states, not two. A licence agreed before the post goes live has no
 * start date yet — the clock starts at publication, because a thirty-day term
 * is thirty days of the post being up, not thirty days from signing. Calling
 * that "expired" would be wrong and calling it "live" would be worse.
 */
export function licenceState(licence: Licence, now = new Date()): LicenceState {
  if (!licence.startsAt) {
    return {
      state: 'not-started',
      because: 'Nothing has been published yet, so the term has not begun.',
    };
  }
  if (!licence.expiresAt) {
    return { state: 'live', endsOn: null, daysLeft: null };
  }

  const ends = new Date(licence.expiresAt);
  if (Number.isNaN(ends.getTime())) {
    // An unparseable date is not a reason to assume the rights are live.
    return { state: 'not-started', because: 'The end of this term could not be read.' };
  }
  if (ends.getTime() <= now.getTime()) return { state: 'expired', endedOn: ends };

  /**
   * Ceiling, not round.
   *
   * A term ending in twenty hours has one day left, not zero. Rounding down
   * shows "0 days left" on a licence that is still in force, which reads as
   * expired — and someone stops a campaign a day early on the strength of it.
   */
  const daysLeft = Math.ceil((ends.getTime() - now.getTime()) / 86_400_000);
  return { state: 'live', endsOn: ends, daysLeft };
}

/** One line a person can act on, rather than a status word. */
export function licenceSummary(licence: Licence, now = new Date()): string {
  const s = licenceState(licence, now);
  const where = licence.territory === 'IN' ? 'in India' : `in ${licence.territory}`;

  if (s.state === 'not-started') return `Agreed ${where}. ${s.because}`;
  if (s.state === 'expired') {
    return `Ended ${s.endedOn.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}. These rights no longer apply.`;
  }
  if (s.endsOn === null) return `Live ${where}, with no end date.`;
  return `Live ${where}. ${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'} left.`;
}

/**
 * Whether a brand can still buy more time on this.
 *
 * Renewable is the brand's right to extend; an expired non-renewable licence
 * is a new negotiation, not a button. Saying so up front is kinder than a
 * refusal after they have typed a number.
 */
export function canRenew(licence: Licence): { can: boolean; why: string } {
  if (!licence.renewable) {
    return { can: false, why: 'This term was agreed as one-off. Extending it is a new agreement.' };
  }
  if (!licence.startsAt) {
    return { can: false, why: 'The term has not started, so there is nothing yet to extend.' };
  }
  return { can: true, why: '' };
}

/**
 * Exclusivity in words, or nothing.
 *
 * Returns null rather than an empty string when there is none, so a caller
 * cannot render a blank line where a restriction would be.
 */
export function exclusivityLine(licence: Licence): string | null {
  if (!licence.exclusivityDays) return null;
  const scope = licence.exclusivityScope.trim();
  const days = `${licence.exclusivityDays} day${licence.exclusivityDays === 1 ? '' : 's'}`;
  return scope
    ? `The creator may not work with ${scope} for ${days}.`
    : `Exclusive for ${days}. The categories it covers were not recorded.`;
}
