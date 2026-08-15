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
