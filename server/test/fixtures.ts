import request = require('supertest');

/**
 * Fixture helpers that fail for a reason you can read.
 *
 * ── The failure this exists for ────────────────────────────────────────
 *
 * Eight suites reached the offer they had just created like this:
 *
 *     const inbox = await http.get('/campaigns/applications/mine')...
 *     await http.post(`/offers/${inbox.body[0].offers[0].id}/accept`)
 *
 * and one of them failed a full-suite run with
 * `Cannot read properties of undefined (reading 'id')`. Twenty isolated runs of
 * the same test passed, so whatever produced it depends on what ran before.
 *
 * Two assumptions were being made, and the endpoint's contract supports
 * neither:
 *
 *   • that `body[0]` is the application just created. `myApplications` returns
 *     *every* application the creator has, ordered by `updatedAt desc` — a
 *     millisecond-precision column, so two rows touched in the same
 *     millisecond have no defined order between them.
 *
 *   • that `offers[0]` exists. The include filters to `status: 'PENDING'` and
 *     takes one, so an application whose offer has already been answered comes
 *     back with an empty array — correctly.
 *
 * Selecting by campaign removes the first assumption entirely. The second is
 * turned into a sentence: if there is no pending offer, that is a real finding
 * about the application's state, and the test should say so rather than throw
 * a TypeError three frames deep in a helper.
 *
 * This does not hide a leak. If rows ever survive a reset, the error now names
 * what was found instead of what was missing.
 */
export async function pendingOfferId(
  http: request.SuperTest<request.Test>,
  token: string,
  campaignId: string,
): Promise<string> {
  const inbox = await http
    .get('/campaigns/applications/mine')
    .set({ Authorization: `Bearer ${token}` })
    .expect(200);

  const rows = inbox.body as {
    id: string;
    status: string;
    campaign?: { id?: string };
    offers?: { id: string }[];
  }[];

  const mine = rows.filter((r) => r.campaign?.id === campaignId);
  if (mine.length === 0) {
    throw new Error(
      `No application on campaign ${campaignId} for this creator. ` +
        `Saw ${rows.length} application(s): ${JSON.stringify(
          rows.map((r) => ({ campaign: r.campaign?.id, status: r.status })),
        )}`,
    );
  }
  if (mine.length > 1) {
    // One creator cannot legitimately hold two applications on one campaign —
    // the unique key forbids it — so this means state survived a reset.
    throw new Error(
      `${mine.length} applications on campaign ${campaignId} for one creator, which the ` +
        `unique key should make impossible. State has leaked between tests.`,
    );
  }

  const offer = mine[0].offers?.[0];
  if (!offer) {
    throw new Error(
      `Application ${mine[0].id} on campaign ${campaignId} has no PENDING offer. ` +
        `Application status is ${mine[0].status}; the include filters offers to PENDING, ` +
        `so the offer was either never created or has already been answered.`,
    );
  }
  return offer.id;
}
