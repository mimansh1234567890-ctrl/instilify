import { proposalPayload, validateProposal } from '../proposal';

const draft = { campaignId: 'camp-1', amount: '3000', message: 'One 30s reel for our launch.' };

// This is a React Native app, so its tsconfig deliberately does not pull in
// Node's globals. The one filesystem read below is typed through Jest instead
// of adding them app-wide, where `process` and `Buffer` would start
// typechecking in code that has neither at runtime. Jest runs from the repo
// root, so the path is relative to it.
const fs = jest.requireActual<{ readFileSync(p: string, encoding: string): string }>('fs');
const app = (f: string) => fs.readFileSync(f.startsWith('../') ? f.slice(3) : `app/${f}`, 'utf8');

describe('validateProposal', () => {
  it('accepts a complete draft', () => {
    expect(validateProposal(draft)).toBeNull();
  });

  it('refuses a proposal that belongs to no campaign', () => {
    // The campaign carries the brief, the budget and the escrow. Without one
    // there is nothing for the money to attach to.
    expect(validateProposal({ ...draft, campaignId: null })).toMatch(/Pick the campaign/);
  });

  it('refuses an empty or zero offer', () => {
    expect(validateProposal({ ...draft, amount: '' })).toMatch(/what you are offering/);
    expect(validateProposal({ ...draft, amount: '0' })).toMatch(/what you are offering/);
  });

  it('refuses a bare number with no brief', () => {
    expect(validateProposal({ ...draft, message: 'make reel' })).toMatch(/would like them to make/);
    expect(validateProposal({ ...draft, message: '            ' })).toMatch(/would like them to make/);
  });
});

describe('proposalPayload', () => {
  it('sends paise, not rupees', () => {
    // The one place the conversion happens. Sending 3000 instead of 300000
    // would offer a creator ₹30.
    expect(proposalPayload(draft, 'creator-1').amount).toBe(300_000);
  });

  it('handles what a brand actually types', () => {
    expect(proposalPayload({ ...draft, amount: '₹12,500' }, 'c').amount).toBe(1_250_000);
  });

  it('trims the message so whitespace does not pass the server floor', () => {
    expect(proposalPayload({ ...draft, message: '  ten chars.  ' }, 'c').message).toBe('ten chars.');
  });
});

/**
 * Reachability, not existence.
 *
 * The tests below used to assert that `creator-detail.tsx` *contains* the
 * string `/send-proposal`, and passed — while nothing in the app navigated to
 * `creator-detail` in the first place. Discover, the one screen built for
 * finding creators, opened a text modal. So the whole brand-initiated flow was
 * unreachable and a green test said otherwise: it confirmed my assumption
 * about the path instead of the path a user actually walks.
 *
 * These follow the chain instead — Discover → profile → composer — because a
 * screen nobody can get to is the same as a screen that does not exist.
 */
describe('the proposal screens', () => {
  it('no longer answers the brand with a "not built" toast', () => {
    expect(app('creator-detail.tsx')).not.toMatch(/notReady/);
    expect(app('send-proposal.tsx')).not.toMatch(/notReady/);
  });

  it('sends the brand to the composer', () => {
    expect(app('creator-detail.tsx')).toMatch(/\/send-proposal/);
  });

  it("shows the server's own refusal rather than a generic failure", () => {
    // "You have already approached this creator" tells the brand something.
    expect(app('send-proposal.tsx')).toMatch(/err instanceof Error \? err\.message/);
  });

  it('gives the creator somewhere for the invitation to arrive', () => {
    expect(app('my-applications.tsx')).toMatch(/myApplications/);
    expect(app('(tabs)/campaigns.tsx')).toMatch(/\/my-applications/);
  });

  it('registers both screens for navigation', () => {
    const layout = app('_layout.tsx');
    expect(layout).toMatch(/send-proposal/);
    expect(layout).toMatch(/my-applications/);
  });
});

describe('reaching Send Proposal from a standing start', () => {
  it('opens the profile from Discover, not a summary modal', () => {
    const discover = app('discover.tsx');
    expect(discover).toMatch(/pathname: '\/creator-detail'/);
    // The dead end this replaced.
    expect(discover).not.toMatch(/pathname: '\/modal'/);
  });

  it('passes the creator id, so the profile knows who it is showing', () => {
    expect(app('discover.tsx')).toMatch(/params: \{ id: c\.id/);
  });

  it('gives a saved creator a route to their profile too', () => {
    expect(app('saved-creators.tsx')).toMatch(/pathname: '\/creator-detail'/);
  });

  it('does not offer Send Proposal to someone who cannot send one', () => {
    // canInvite was defined in useRole and never read, so a creator browsing
    // another creator got a button whose only outcome was a 403.
    expect(app('creator-detail.tsx')).toMatch(/canInvite &&/);
  });

  it('picks from the brand\'s own campaigns, not the marketplace', () => {
    // getCampaigns({ status: 'ACTIVE' }) is the public list: it offered other
    // brands' campaigns, which 403 on invite, and could show "no open campaign"
    // to a brand who had one.
    // Matched on the call, not the text: the comment explaining the old
    // behaviour mentions the old call, and a test that greps prose is the kind
    // of test that let this bug through in the first place.
    const composer = app('send-proposal.tsx');
    expect(composer).toMatch(/await api\.getMyCampaigns\(\)/);
    expect(composer).not.toMatch(/await api\.getCampaigns\(/);
  });

  it('keeps the creator when the brand goes off to create a campaign', () => {
    // `replace` dropped this screen and the creatorId with it.
    expect(app('send-proposal.tsx')).not.toMatch(/replace\('\/campaign-new'\)/);
  });
});

describe('a campaign created as Active is actually published', () => {
  it('sends the chosen status to the server', () => {
    // addCampaign never sent one, so the server default — DRAFT — won every
    // time while the toast said "is now active", and every invite was then
    // refused with "this campaign is not open".
    expect(app('../lib/campaigns.tsx')).toMatch(/status: TO_SERVER_STATUS/);
  });
});

describe('the screens after a deal is agreed', () => {
  it('gives a settled negotiation somewhere to go', () => {
    // The screen ended at "Agreed price" with no button, so both parties had
    // to guess the next URL — the brand to fund, the creator to find the work.
    expect(app('negotiate.tsx')).toMatch(/pathname: '\/campaign-detail'/);
  });

  it('does not send an accepted application back to the offer composer', () => {
    const inbox = app('my-applications.tsx');
    expect(inbox).toMatch(/r\.status === 'ACCEPTED' \|\| r\.status === 'COMPLETED'/);
  });

  it('stops claiming an offer is on the table when none is live', () => {
    // Declining leaves the application NEGOTIATING with no offer, and the card
    // went on saying "Offer on the table" with no amount beside it.
    expect(app('my-applications.tsx')).toMatch(/Waiting on a new offer/);
  });

  it('lets a creator apply from the screen that describes the job', () => {
    expect(app('campaign-detail.tsx')).toMatch(/Apply to this campaign/);
  });

  it('will not offer to fund an amount nobody agreed', () => {
    // It used to fall back to the asking rate, then the whole campaign budget.
    const detail = app('campaign-detail.tsx');
    expect(detail).toMatch(/const minor = Number\(app\.agreedAmount \?\? 0\);/);
  });

  it('reloads screens when they come back into view', () => {
    // There was not one useFocusEffect in the app, so the other party's action
    // was invisible until the screen was destroyed and remounted.
    for (const f of ['campaign-detail.tsx', 'my-applications.tsx', 'negotiate.tsx', 'notifications.tsx']) {
      expect(app(f)).toMatch(/useFocusEffect/);
    }
  });

  it('shows real payouts, not an invented history', () => {
    // Asserted on the seed array, not on the words: the comment explaining
    // what was removed names the old rows, and grepping prose is exactly the
    // habit that let the unreachable Send Proposal ship green.
    const payouts = app('payouts.tsx');
    expect(payouts).toMatch(/api\.getTransactions\(\)/);
    expect(payouts).not.toMatch(/const PAYOUTS/);
    expect(payouts).not.toMatch(/txnId: 'TXN/);
  });

  it('sends the payout links to the screen that registers an account', () => {
    expect(app('settings.tsx')).toMatch(/'\/payout-account'/);
    expect(app('withdraw.tsx')).toMatch(/'\/payout-account'/);
  });
});

describe('claims the product cannot support', () => {
  it('does not call a client-side sort "AI"', () => {
    // The sparkles button set a flag, and the flag sorted the twenty rows
    // already on screen by engagement. No model, no request — while
    // POST /discover/ai-match exists, is OpenAI-backed, and had zero callers.
    const discover = app('discover.tsx');
    expect(discover).not.toMatch(/aiBannerTitle}>AI Smart Match/);
    expect(discover).toMatch(/Sort by engagement/);
  });

  it('does not offer an "AI Match" tile that is a sort', () => {
    expect(app('(tabs)/index.tsx')).not.toMatch(/label: 'AI Match'/);
  });

  it('audience screen calls real social-accounts API, not fabricated demographics', () => {
    // The old screen had fabricated 62% female, 38% aged 18-24, Mumbai 22%
    // with no social ingestion. The new screen calls GET /social-accounts.
    const src = app('audience.tsx');
    expect(src).toMatch(/getSocialAccounts/);
    expect(src).not.toMatch(/62%/);
    expect(src).not.toMatch(/FabricatedAudience/);
  });
});
