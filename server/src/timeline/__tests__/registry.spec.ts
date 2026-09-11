import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * The timeline is a filter, so its registry is the feature.
 *
 * `forCampaign` queries `action: { in: DEAL_ACTIONS }` against audit rows found
 * by `resourceId`. That means a registered action is only ever visible if two
 * separate things hold, and neither of them is checked anywhere:
 *
 *   1. **Something writes it.** `contract.declined` sat in the registry with a
 *      label — and `ContractStatus` has no DECLINED and the service has no
 *      decline path, so it could never appear. A label for something that
 *      cannot happen is the same defect as a screen calling a route that does
 *      not exist.
 *
 *   2. **It is written against a resource the timeline gathers ids for.** The
 *      whole cancellation flow was written against the escrow and simply
 *      filtered out; refunds are written against the refund, so registering
 *      `refund.settled` alone would still have shown nothing until the ids
 *      were collected too.
 *
 * Both are silent failures — no error, no empty result, just a deal history
 * missing the part where the money went back. These are the two checks.
 */

const SRC = join(__dirname, '..', '..');
const timeline = readFileSync(join(SRC, 'timeline', 'timeline.service.ts'), 'utf8');

const DEAL_ACTIONS = [
  ...new Set(
    timeline
      .slice(timeline.indexOf('const DEAL_ACTIONS'), timeline.indexOf('] as const'))
      .match(/'[a-z_]+\.[a-z_]+'/g)!
      .map((s) => s.slice(1, -1)),
  ),
];

/** The resource types `forCampaign` gathers ids for. */
const GATHERED = ['campaign', 'application', 'offer', 'contract', 'escrow', 'milestone', 'dispute', 'refund', 'review'];

/**
 * Actions built at runtime rather than written as a literal, and where.
 *
 * Each is genuinely written; a literal scan just cannot see it. Listed
 * explicitly so a *new* unwritten action cannot hide behind "probably dynamic".
 */
const WRITTEN_DYNAMICALLY: Record<string, string> = {
  'application.shortlisted': 'campaigns.service — `application.${status.toLowerCase()}`',
  'application.accepted': 'campaigns.service — `application.${status.toLowerCase()}`',
  'application.rejected': 'campaigns.service — `application.${status.toLowerCase()}`',
  'offer.rejected': 'offers.service — the `move()` helper takes the action',
  'offer.withdrawn': 'offers.service — the `move()` helper takes the action',
  'milestone.started': 'milestones.service — the `move()` helper takes the action',
  'milestone.revision_requested': 'milestones.service — the `move()` helper takes the action',
  'milestone.approved': 'milestones.service — the `move()` helper takes the action',
  'contract.declined': 'contracts.service — the action is chosen before the write',
  'dispute.withdrawn': 'disputes.service — ternary on whether it is a withdrawal',
  'campaign.completed': 'campaigns.service — ternary on the next status',
  'campaign.closed': 'campaigns.service — ternary on the next status',
};

/** Every `action: '...'` in the server, with the resourceType beside it. */
function writers() {
  const found = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.endsWith('.ts') || entry.endsWith('.spec.ts') || full.includes('timeline')) continue;
      const src = readFileSync(full, 'utf8');
      for (const m of src.matchAll(/action:\s*'([a-z_]+\.[a-z_]+)'/g)) {
        const near = src.slice(m.index!, m.index! + 260);
        const rt = /resourceType:\s*'(\w+)'/.exec(near);
        if (!found.has(m[1])) found.set(m[1], rt ? rt[1] : '?');
      }
    }
  };
  walk(SRC);
  return found;
}

describe('every event the timeline can render', () => {
  const written = writers();

  it('is actually written by something', () => {
    const orphans = DEAL_ACTIONS.filter((a) => !written.has(a) && !(a in WRITTEN_DYNAMICALLY));
    expect(orphans).toEqual([]);
  });

  it('is written against a resource the timeline gathers ids for', () => {
    // Registering the action is only half of it: an audit row keyed to
    // something `forCampaign` never looks up is filtered out just as silently.
    const unreachable = DEAL_ACTIONS.filter((a) => {
      const rt = written.get(a);
      return rt !== undefined && !GATHERED.includes(rt);
    });
    expect(unreachable).toEqual([]);
  });

  it('has a human label, and no label describes an event that is not registered', () => {
    const labels = [
      ...timeline
        .slice(timeline.indexOf('const LABELS'), timeline.indexOf('@Injectable'))
        .matchAll(/'([a-z_]+\.[a-z_]+)':/g),
    ].map((m) => m[1]);

    expect(DEAL_ACTIONS.filter((a) => !labels.includes(a))).toEqual([]);
    expect(labels.filter((l) => !DEAL_ACTIONS.includes(l))).toEqual([]);
  });

  it('gathers ids for every resource type this test claims it does', () => {
    /*
     * `GATHERED` being too small fails the check above, which is safe. Too
     * large is the dangerous direction: it would wave through an action keyed
     * to something `forCampaign` never looks up — exactly the refund case.
     * So the list is held against what the service really queries.
     */
    const MODEL: Record<string, string> = {
      campaign: 'campaign',
      application: 'campaignApplication',
      offer: 'offer',
      contract: 'contract',
      escrow: 'escrow',
      milestone: 'milestone',
      dispute: 'dispute',
      refund: 'refund',
      review: 'review',
    };
    const body = timeline.slice(timeline.indexOf('async forCampaign'));
    const notQueried = GATHERED.filter((t) => !body.includes(`this.prisma.${MODEL[t]}.find`));
    expect(notQueried).toEqual([]);
  });

  it('does not carry an internal operations flag', () => {
    // These are written for whoever is on call, not for the two parties, and a
    // brand reading "escrow ageing flagged" on their own deal learns nothing
    // except that they are being watched.
    for (const internal of ['escrow.ageing_flagged', 'payout.reconciliation_needed', 'refund.unknown']) {
      expect(DEAL_ACTIONS).not.toContain(internal);
    }
  });
});
