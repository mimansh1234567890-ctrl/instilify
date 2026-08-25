import { ONBOARDING_SLIDES } from '../onboardingSlides';

/**
 * The first four screens anybody sees, checked against what the app does.
 *
 * These are the reason somebody signs up, and everything after them is judged
 * against what they said. Three promised things the product does not do:
 *
 *   an AI matching engine, which lib/features.ts records as absent —
 *   "No AI backend exists"
 *
 *   smart contracts, where escrow is double-entry rows in Postgres
 *
 *   automatic release on milestone completion, where a brand's approval is
 *   the whole protection
 *
 * The copy lives in its own module so these can be asserted against the real
 * strings rather than grepped out of a component — the third attempt at this
 * pattern, after two tests that read files with `fs` and failed the root
 * typecheck while jest passed them.
 */
describe('onboarding claims', () => {
  const text = ONBOARDING_SLIDES.map((s) => `${s.title} ${s.desc}`).join(' ');

  it('does not sell an AI that does not exist', () => {
    expect(text).not.toMatch(/AI[- ]powered/i);
    expect(text).not.toMatch(/intelligent matching/i);
  });

  it('does not call the ledger a smart contract', () => {
    expect(text).not.toMatch(/smart contract/i);
  });

  it('does not promise money moves without approval', () => {
    expect(text).not.toMatch(/automatically on milestone|releases? automatically/i);
    // And says who does release it, because that is the protection.
    expect(text).toMatch(/approves/i);
  });

  it('does not claim real-time where the screen simply fetches', () => {
    expect(text).not.toMatch(/real[- ]time/i);
  });

  it('still describes what the product genuinely does', () => {
    // Escrow, discovery and collaboration are all real and tested; the point
    // was never to remove the pitch, only the parts that were untrue.
    expect(text).toMatch(/escrow/i);
    expect(text).toMatch(/search|shortlist/i);
    expect(text).toMatch(/chat|contract/i);
  });

  it('keeps every slide short enough to read on a phone', () => {
    for (const slide of ONBOARDING_SLIDES) {
      expect(slide.desc.length).toBeLessThanOrEqual(200);
      expect(slide.title.length).toBeLessThanOrEqual(40);
    }
  });
});
