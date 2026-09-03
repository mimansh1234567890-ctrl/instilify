import { CampaignStatus } from '@prisma/client';

import { CARRIED_OVER, NOT_CARRIED, copyTitle, duplicateData } from '../duplicate';

const source = {
  id: 'camp-1',
  slug: 'autumn-kit',
  brandId: 'brand-old',
  orgId: 'org-old',
  status: CampaignStatus.COMPLETED,
  title: 'Autumn kit',
  description: 'Three reels',
  brief: 'Shoot outdoors, golden hour.',
  requirements: 'Must tag @brand',
  budgetTotal: 900_000n,
  budgetSpent: 750_000n,
  currency: 'INR',
  type: 'FIXED_FEE',
  visibility: 'public',
  platforms: ['INSTAGRAM'],
  niche: 'fashion',
  category: 'apparel',
  targetAudience: { age: '18-24' },
  deliverables: [{ format: 'reel', quantity: 3 }],
  contentTypes: ['video'],
  hashtags: ['#autumn'],
  dos: ['Show the label'],
  donts: ['No competitor products'],
  maxCreators: 9,
  acceptedCount: 9,
  applicationCount: 41,
  views: 1_204,
  featured: true,
  featuredUntil: new Date('2026-01-01'),
  startDate: new Date('2025-09-01'),
  endDate: new Date('2025-10-01'),
  applicationDeadline: new Date('2025-08-20'),
  metadata: { revisionLimit: 2 },
  createdAt: new Date('2025-08-01'),
  updatedAt: new Date('2025-10-02'),
};

const opts = { brandId: 'brand-new', orgId: 'org-new', title: 'Autumn kit (copy)' };

describe('duplicating a campaign', () => {
  const copy = duplicateData(source, opts) as Record<string, unknown>;

  it('carries the brief across', () => {
    expect(copy.brief).toBe('Shoot outdoors, golden hour.');
    expect(copy.requirements).toBe('Must tag @brand');
    expect(copy.deliverables).toEqual([{ format: 'reel', quantity: 3 }]);
    expect(copy.dos).toEqual(['Show the label']);
    expect(copy.donts).toEqual(['No competitor products']);
    expect(copy.platforms).toEqual(['INSTAGRAM']);
    expect(copy.budgetTotal).toBe(900_000n);
    expect(copy.metadata).toEqual({ revisionLimit: 2 });
  });

  describe('does not carry the old campaign’s life', () => {
    it('leaves the spend behind', () => {
      // The bug this exists to prevent: `{ ...campaign }` gives a brand-new
      // campaign ₹7,50,000 already spent against nine creators who have never
      // heard of it.
      expect(copy.budgetSpent).toBeUndefined();
      expect(copy.acceptedCount).toBeUndefined();
      expect(copy.applicationCount).toBeUndefined();
      expect(copy.views).toBeUndefined();
    });

    it('leaves the unique slug behind, which would fail the write', () => {
      expect(copy.slug).toBeUndefined();
    });

    it('leaves dates behind rather than copying expired ones forward', () => {
      // An applicationDeadline in the past makes a campaign nobody can apply
      // to, and it looks exactly like one that is merely unpopular.
      expect(copy.startDate).toBeUndefined();
      expect(copy.endDate).toBeUndefined();
      expect(copy.applicationDeadline).toBeUndefined();
    });

    it('does not carry featuring that was paid for on the original', () => {
      expect(copy.featured).toBeUndefined();
      expect(copy.featuredUntil).toBeUndefined();
    });

    it('names a reason for everything it drops', () => {
      // The list is documentation that has to stay true: an entry with no
      // reason is a field somebody dropped without deciding to.
      for (const [field, reason] of Object.entries(NOT_CARRIED)) {
        expect(reason.length).toBeGreaterThan(5);
        expect(CARRIED_OVER as readonly string[]).not.toContain(field);
      }
    });
  });

  it('is always a draft, whatever the original was', () => {
    // A duplicate that went live on creation is a campaign published without
    // anybody re-reading it — and with no dates, because they were dropped.
    expect(copy.status).toBe(CampaignStatus.DRAFT);
    expect(duplicateData({ ...source, status: CampaignStatus.ACTIVE }, opts).status).toBe(
      CampaignStatus.DRAFT,
    );
  });

  it('belongs to the person duplicating, not the original owner', () => {
    // They may have joined or left an organisation since.
    expect(copy.brandId).toBe('brand-new');
    expect(copy.orgId).toBe('org-new');
  });

  it('does not copy a field the model gains later', () => {
    // The safe direction for a model that holds spend counters: a new column
    // stays behind until somebody adds it to CARRIED_OVER on purpose.
    const withNewColumn = duplicateData(
      { ...source, someNewCounter: 42 },
      opts,
    ) as Record<string, unknown>;
    expect(withNewColumn.someNewCounter).toBeUndefined();
  });
});

describe('naming the copy', () => {
  it('appends "(copy)" the first time', () => {
    expect(copyTitle('Autumn kit', ['Autumn kit'])).toBe('Autumn kit (copy)');
  });

  it('numbers rather than stacking "(copy) (copy)"', () => {
    expect(copyTitle('Autumn kit', ['Autumn kit', 'Autumn kit (copy)'])).toBe('Autumn kit (copy 2)');
  });

  it('duplicates a copy back to the base name', () => {
    // Duplicating "Autumn kit (copy)" gives "(copy 2)", not "(copy) (copy)".
    expect(copyTitle('Autumn kit (copy)', ['Autumn kit', 'Autumn kit (copy)'])).toBe(
      'Autumn kit (copy 2)',
    );
    expect(copyTitle('Autumn kit (copy 2)', ['Autumn kit (copy)', 'Autumn kit (copy 2)'])).toBe(
      'Autumn kit (copy 3)',
    );
  });

  it('ignores case when looking for a clash', () => {
    expect(copyTitle('Autumn kit', ['autumn kit (copy)'])).toBe('Autumn kit (copy 2)');
  });

  it('still produces a name for a brand with a thousand copies', () => {
    // A duplicate that refuses to be made is worse than one with a dull name.
    const many = ['Autumn kit (copy)', ...Array.from({ length: 1200 }, (_, i) => `Autumn kit (copy ${i + 2})`)];
    expect(copyTitle('Autumn kit', many)).toBe('Autumn kit (copy)');
  });
});
