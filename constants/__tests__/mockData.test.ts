import {
  campaigns,
  conversations,
  creatorCategories,
  creators,
  initials,
  notifFilters,
  notifications,
  threads,
} from '../mockData';

describe('initials', () => {
  it('takes the first letter of the first two words', () => {
    expect(initials('Sarah Chen')).toBe('SC');
    expect(initials('Mimansh Verma')).toBe('MV');
  });

  it('caps at two letters for longer names', () => {
    expect(initials('Maria del Carmen Ruiz')).toBe('MD');
  });

  it('handles a single name', () => {
    expect(initials('Priya')).toBe('P');
  });

  it('ignores extra whitespace', () => {
    expect(initials('  Alex   Rivera  ')).toBe('AR');
  });

  it('returns an empty string for an empty name rather than throwing', () => {
    expect(initials('')).toBe('');
    expect(initials('   ')).toBe('');
  });

  it('uppercases lowercase input', () => {
    expect(initials('yuki tanaka')).toBe('YT');
  });
});

describe('seed data integrity', () => {
  it('has unique ids in every collection', () => {
    for (const list of [conversations, creators, campaigns, notifications]) {
      const ids = list.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('only seeds threads for conversations that exist', () => {
    const convoIds = new Set(conversations.map((c) => c.id));
    for (const threadId of Object.keys(threads)) {
      expect(convoIds.has(threadId)).toBe(true);
    }
  });

  it('gives every creator a category the Discover chips can select', () => {
    for (const creator of creators) {
      expect(creatorCategories).toContain(creator.category);
    }
  });

  it('keeps campaign progress within 0..1', () => {
    for (const campaign of campaigns) {
      expect(campaign.progress).toBeGreaterThanOrEqual(0);
      expect(campaign.progress).toBeLessThanOrEqual(1);
    }
  });

  it('covers every notification type with a filter chip', () => {
    const covered = new Set(Object.values(notifFilters).flatMap((types) => types ?? []));
    for (const notification of notifications) {
      expect(covered.has(notification.type)).toBe(true);
    }
  });

  it('maps All to every notification', () => {
    expect(notifFilters.All).toBeNull();
  });
});
