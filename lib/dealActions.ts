import { api } from './api';
import type { DeliverableVersion } from './api';
import type { Cancellation } from './resolution';

/**
 * Two calls that belong in `lib/api.ts` and cannot go there yet.
 *
 * Both close a loop where the server has been complete for some time and the
 * app had no way to reach it:
 *
 *   - a funded escrow could be answered about but never ended, because nothing
 *     called `POST /escrows/:id/cancellations`
 *   - the portfolio reads deliverables marked `featuredOnProfile`, and nothing
 *     called the route that sets the flag — so it could never fill up
 *
 * `lib/api.ts` is the right home and is being edited by someone else. Adding
 * them there would mean committing their unfinished work along with mine, so
 * they sit here, built on the same client and its public `request`, until that
 * file is free. **Move them into `ApiClient` and delete this file** — there is
 * no reason for a second place to describe the API, and leaving one would
 * become the kind of split this codebase has been paying for elsewhere.
 */

/**
 * Propose ending a deal. Moves no money on its own.
 *
 * The name is deliberate. The server's own summary is "Propose ending this
 * deal — both parties must agree; one party alone is a dispute", so calling it
 * `cancelEscrow` would promise something it does not do.
 *
 * The split is not sent. `ProposeDto` accepts `proposedRelease` and
 * `proposedRefund` and then *checks* them against what it computes, refusing a
 * client that disagrees rather than quietly normalising it. What has already
 * been released is a fact, not something either side asserts, so the honest
 * request names only the reason.
 */
export function proposeCancellation(escrowId: string, reason: string): Promise<Cancellation> {
  return api.request<Cancellation>(`/escrows/${escrowId}/cancellations`, {
    method: 'POST',
    body: { reason },
  });
}

/**
 * A submitted version, with the flag the portfolio actually reads.
 *
 * The server returns the whole `MilestoneDeliverable` row — its `deliverables`
 * query uses `include`, not `select` — so `featuredOnProfile` has always been
 * in the response. Only the type in `lib/api.ts` leaves it out, and that file
 * is not mine to edit yet.
 */
export type FeaturableVersion = DeliverableVersion & { featuredOnProfile?: boolean };

/**
 * Show or hide one delivered piece on the creator's public card.
 *
 * Only the creator who submitted it may call this, and the card additionally
 * requires the campaign to be complete and the work approved — so a successful
 * call does not on its own mean the piece will appear.
 */
export function setDeliverableFeatured(
  deliverableId: string,
  featured: boolean,
): Promise<{ featuredOnProfile: boolean }> {
  return api.request<{ featuredOnProfile: boolean }>(
    `/deliverables/${deliverableId}/featured`,
    { method: 'POST', body: { featured } },
  );
}
