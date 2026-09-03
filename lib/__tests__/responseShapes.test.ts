/**
 * Screens reading keys the server does not send.
 *
 * Three of these have been found by hand now, and each looked like "no data
 * yet" rather than a bug:
 *
 *   • the follow-up queue read `res.followUps` from a response whose keys are
 *     `overdueTasks` and `staleContacts`, so it rendered empty forever;
 *   • app/saved.tsx reads `res.items` from one whose only key is `saved`;
 *   • payment-methods read `m.type`, `m.icon`, `m.id`, `m.label`, `m.detail`
 *     and `m.verified` from objects carrying `reference`,
 *     `verifiedWithProvider` and `connectedAt` — and `alpha(undefined)` throws,
 *     so that screen would have crashed for any creator with a payout account.
 *     It never did, because no demo account has one.
 *
 * The shapes below are what the server returns today, copied from the service.
 * A screen reading anything else is the bug this catches.
 */

const fs = jest.requireActual<{ readFileSync(p: string, encoding: string): string }>('fs');

/** Keys `/wallet/payment-methods` puts on each method. */
const PAYMENT_METHOD_KEYS = ['reference', 'verifiedWithProvider', 'connectedAt'];

function readsOn(variable: string, src: string): string[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  return [...new Set([...code.matchAll(new RegExp(`\\b${variable}\\.(\\w+)`, 'g'))].map((m) => m[1]))];
}

describe('screens read the keys the server actually sends', () => {
  it('payment-methods reads only what /wallet/payment-methods returns', () => {
    const src = fs.readFileSync('app/payment-methods.tsx', 'utf8');
    const unknown = readsOn('m', src).filter((k) => !PAYMENT_METHOD_KEYS.includes(k));

    expect(unknown).toEqual([]);
  });
});

describe('the licence fields /content-rights reads', () => {
  /**
   * The recurring defect this file exists for: a screen reading a key the
   * server never sends. Follow-ups, saved campaigns and payment methods each
   * looked like "no data yet" for exactly that reason.
   *
   * `/campaigns/:id/content` includes licences as whole rows, so the contract
   * is the Prisma model — and this checks the fields `lib/licence.ts` reaches
   * for are all really columns on it.
   */
  const schema = fs.readFileSync('server/prisma/schema.prisma', 'utf8');
  const model = schema.slice(
    schema.indexOf('model ContentLicence {'),
    schema.indexOf('}', schema.indexOf('model ContentLicence {')),
  );

  const READ_BY_THE_SCREEN = [
    'scope',
    'territory',
    'durationDays',
    'startsAt',
    'expiresAt',
    'exclusivityDays',
    'exclusivityScope',
    'renewable',
    'renewedFromId',
  ];

  it('finds the model at all', () => {
    // Without this a renamed model would make every assertion below vacuous.
    expect(model).toContain('scope');
    expect(model.length).toBeGreaterThan(200);
  });

  it.each(READ_BY_THE_SCREEN)('has a column called %s', (field) => {
    expect(model).toMatch(new RegExp(`^\\s+${field}\\s`, 'm'));
  });

  it('includes licences on the campaign content endpoint', () => {
    // The screen gets them from this one call. If the include is dropped, the
    // rights section silently renders as "no usage rights agreed", which is a
    // statement about the deal rather than about the request.
    const service = fs.readFileSync('server/src/content/content.service.ts', 'utf8');
    const forCampaign = service.slice(service.indexOf('async forCampaign'));
    expect(forCampaign.slice(0, 600)).toContain('licences: true');
  });
});
