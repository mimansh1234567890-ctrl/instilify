import { CreatorCardService } from '../creator-card.service';

/**
 * What the public creator card says about where a follower count came from.
 *
 * This page is forwarded to brands as evidence, so the provenance line is the
 * substance of it, not a footnote. `byHandle` has always loaded each connected
 * account and its newest snapshot — the figure Instilify read from the
 * platform's own API — and the page rendered none of it, printing instead that
 * "Instilify does not connect to Instagram or YouTube". Five real OAuth
 * providers and a scheduled `audience-sync` say otherwise.
 *
 * `html` is a pure function of what `byHandle` loaded, so these assert on the
 * markup directly rather than standing up a server.
 */
describe('creator card, reach section', () => {
  // `html` reads neither of these; they exist because the constructor does.
  const service = new CreatorCardService(
    {} as never,
    { forCreator: jest.fn() } as never,
  );

  const base = {
    reputation: { rated: false, score: null, factors: [], weights: {},
      history: { campaignsCompleted: 0, distinctBrands: 0, repeatBrands: 0,
        milestonesDelivered: 0, milestonesOnTime: 0, disputes: 0,
        reviewCount: 0, averageRating: null } },
    featured: [],
    reviews: [],
  };

  const card = (over: Record<string, unknown>, accounts: unknown[] = []) =>
    service.html(
      {
        ...base,
        user: {
          id: 'u1', name: 'Aarav', handle: 'aarav', avatarUrl: null, bio: '',
          verified: false,
          creatorProfile: {
            niche: 'Fashion', category: null, platforms: [], ratePerPost: 0n,
            locationCity: null, instagramHandle: null, youtubeHandle: null,
            followerProofUrl: null, followersUpdatedAt: null,
            totalFollowers: 0, ...over,
          },
          socialAccounts: accounts,
        },
      } as never,
      'https://instilify.test',
    );

  const connected = (followers: number, username = 'aarav') => [{
    platform: 'INSTAGRAM', username, lastSyncedAt: new Date('2026-08-20'),
    snapshots: [{ followers, mediaCount: 12, totalViews: 0n,
      fetchedAt: new Date('2026-08-20'), source: 'PLATFORM_API' }],
  }];

  it('shows a figure the platform returned, and does not call it unverified', () => {
    const html = card({}, connected(250_000));

    expect(html).toContain('Reach — read from the platform');
    expect(html).toContain('2,50,000');
    expect(html).toContain('20 August 2026');
    expect(html).not.toContain('does not connect');
  });

  it('still says a typed-in figure is unverified when nothing is connected', () => {
    // The original wording was right for this case, and stays.
    const html = card({ totalFollowers: 250_000 }, []);

    expect(html).toContain('Reach — stated by the creator');
    expect(html).toContain('has not connected an account');
    expect(html).toContain('not verified');
  });

  it('keeps the two apart when a creator has both', () => {
    const html = card({ totalFollowers: 900_000 }, connected(250_000));

    expect(html).toContain('Reach — read from the platform');
    expect(html).toContain('Reach — stated by the creator');
    // The claim that must not survive: the typed figure is theirs, but the
    // platform does connect, and a brand can see both numbers side by side.
    expect(html).not.toContain('has not connected an account');
    expect(html).toContain('separate from the connected figures above');
  });

  it('escapes a username rather than letting it become markup', () => {
    // The card is public HTML built from a string the creator controls.
    const html = card({}, connected(1_000, '"><script>alert(1)</script>'));

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
