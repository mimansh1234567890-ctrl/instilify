import { proposalPayload, validateProposal } from '../proposal';

const draft = { campaignId: 'camp-1', amount: '3000', message: 'One 30s reel for our launch.' };

// This is a React Native app, so its tsconfig deliberately does not pull in
// Node's globals. The one filesystem read below is typed through Jest instead
// of adding them app-wide, where `process` and `Buffer` would start
// typechecking in code that has neither at runtime. Jest runs from the repo
// root, so the path is relative to it.
const fs = jest.requireActual<{ readFileSync(p: string, encoding: string): string }>('fs');
const app = (f: string) => fs.readFileSync(`app/${f}`, 'utf8');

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
 * The screens themselves have no render test — this repo has no React Native
 * testing library, and adding one to assert three things would be a bigger
 * change than the feature. What is checked here is the part that was actually
 * wrong before: the button did nothing.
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
