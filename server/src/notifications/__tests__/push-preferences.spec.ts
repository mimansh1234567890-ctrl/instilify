import { NotificationType } from '@prisma/client';

import { ALWAYS_PUSHED, isControllable, pushAllowed, type PushPreferences } from '../push-preferences';

const ALL_OFF: NonNullable<PushPreferences> = {
  pushCampaign: false,
  pushApplication: false,
  pushMessage: false,
  pushContract: false,
  pushReview: false,
  pushMilestone: false,
  pushSystem: false,
};

describe('push preferences', () => {
  it('pushes everything when nobody has saved a row', () => {
    // The row is written lazily, so "no row" is the state of almost every
    // account. Reading it as "no notifications" would silence the platform for
    // everyone who has never opened the settings screen.
    for (const type of Object.values(NotificationType)) {
      expect(pushAllowed(type, null)).toBe(true);
    }
  });

  it('respects a category that has been turned off', () => {
    expect(pushAllowed(NotificationType.MESSAGE, ALL_OFF)).toBe(false);
    expect(pushAllowed(NotificationType.CAMPAIGN, ALL_OFF)).toBe(false);
    expect(pushAllowed(NotificationType.REVIEW, ALL_OFF)).toBe(false);
  });

  it('leaves one category alone when another is turned off', () => {
    expect(pushAllowed(NotificationType.MESSAGE, { ...ALL_OFF, pushCampaign: true })).toBe(false);
    expect(pushAllowed(NotificationType.CAMPAIGN, { ...ALL_OFF, pushCampaign: true })).toBe(true);
  });

  describe('money cannot be silenced', () => {
    it('pushes PAYMENT and ESCROW even with everything off', () => {
      // The point of the design: there is no column for these, so there is
      // nothing to read and nothing to forget to check. A person who wants no
      // pushes at all turns them off for the whole app, knowingly, rather than
      // hiding one category of surprise.
      expect(pushAllowed(NotificationType.PAYMENT, ALL_OFF)).toBe(true);
      expect(pushAllowed(NotificationType.ESCROW, ALL_OFF)).toBe(true);
    });

    it('names exactly those two', () => {
      expect([...ALWAYS_PUSHED].sort()).toEqual(
        [NotificationType.PAYMENT, NotificationType.ESCROW].sort(),
      );
    });

    it('does not offer them as switches', () => {
      expect(isControllable(NotificationType.PAYMENT)).toBe(false);
      expect(isControllable(NotificationType.ESCROW)).toBe(false);
    });

    it('offers every other category as a switch', () => {
      const controllable = Object.values(NotificationType).filter(isControllable);
      expect(controllable).toHaveLength(Object.values(NotificationType).length - 2);
    });
  });

  it('has a decision for every category the schema defines', () => {
    // A `NotificationType` added without a line in COLUMN is a compile error,
    // not a silent fall-through. This asserts the runtime side of that: every
    // enum value resolves to a definite answer rather than undefined.
    for (const type of Object.values(NotificationType)) {
      expect(typeof pushAllowed(type, ALL_OFF)).toBe('boolean');
      expect(typeof isControllable(type)).toBe('boolean');
    }
  });
});
