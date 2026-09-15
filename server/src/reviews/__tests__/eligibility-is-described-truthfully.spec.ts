const fs = jest.requireActual<{ readFileSync(p: string, e: string): string }>('fs');

/**
 * What the API says a review requires, against what it actually requires.
 *
 * `REVIEWABLE_ESCROW` started as RELEASED alone. A second branch was added for
 * the ending Phase 2 introduced — a deal paid in part and then closed by
 * agreement — and the prose did not follow: the service header and the Swagger
 * description both still said RELEASED.
 *
 * That is worse than an out-of-date comment. A creator whose campaign was cut
 * short reads the documented rule, concludes they cannot review it, and the
 * platform loses the reputation data it exists to accumulate — while the code
 * would have accepted the review all along.
 *
 * So the description is held against the constant. Adding a third branch
 * without saying so fails here.
 */

const service = fs.readFileSync('src/reviews/reviews.service.ts', 'utf8');
const controller = fs.readFileSync('src/reviews/reviews.controller.ts', 'utf8');

/** The escrow statuses the code will actually accept. */
function reviewableStatuses(): string[] {
  const block = service.slice(
    service.indexOf('const REVIEWABLE_ESCROW'),
    service.indexOf('@Injectable()'),
  );
  return [...new Set(block.match(/EscrowStatus\.([A-Z_]+)/g) ?? [])].map((m) => m.split('.')[1]);
}

describe('the documented rule for reviewing a deal', () => {
  it('names every escrow status the code accepts', () => {
    const statuses = reviewableStatuses();
    expect(statuses.length).toBeGreaterThan(1);

    const description = /Requires the campaign to be COMPLETED[^']*/.exec(controller)?.[0] ?? '';
    for (const status of statuses) {
      expect(description).toContain(status);
    }
  });

  it('says so in the service header too, which is what a reader opens first', () => {
    const header = service.slice(0, service.indexOf('export type ReviewInput'));
    for (const status of reviewableStatuses()) {
      expect(header).toContain(status);
    }
  });

  it('still requires money to have reached the creator, not merely a finished campaign', () => {
    // The branch that admits a cancelled escrow is conditional on a real
    // payment, and must stay that way — otherwise every abandoned campaign
    // becomes reviewable and reputation means nothing.
    const block = service.slice(
      service.indexOf('const REVIEWABLE_ESCROW'),
      service.indexOf('@Injectable()'),
    );
    expect(block).toMatch(/CANCELLED[\s\S]*releasedAmount:\s*\{\s*gt:\s*0\s*\}/);
  });
});

export {};
