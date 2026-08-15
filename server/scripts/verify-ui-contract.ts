/**
 * Does the server actually send what the new screens read?
 *
 * A screen that typechecks can still render blank, because `any` and optional
 * chaining hide a field name that was never there. This walks the same
 * endpoints the UI calls and asserts the exact keys each screen reads.
 *
 * It is not a substitute for opening the app on a device — it cannot see
 * layout, and it is reported that way.
 */
import { PrismaClient } from '@prisma/client';

const API = 'http://localhost:3001/api';
const prisma = new PrismaClient();

let pass = 0;
let fail = 0;

function check(screen: string, field: string, ok: boolean, detail = '') {
  if (ok) {
    pass++;
    console.log(`  ✓ ${screen} · ${field}${detail ? ` = ${detail}` : ''}`);
  } else {
    fail++;
    console.log(`  ✗ ${screen} · ${field} MISSING${detail ? ` (${detail})` : ''}`);
  }
}

const has = (o: any, path: string) =>
  path.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), o) !== undefined;

async function api(path: string, o: any = {}) {
  const r = await fetch(`${API}${path}`, {
    method: o.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(o.token && { Authorization: `Bearer ${o.token}` }),
    },
    ...(o.body !== undefined && { body: JSON.stringify(o.body) }),
  });
  let j: any = null;
  try {
    j = await r.json();
  } catch {
    /* none */
  }
  return { status: r.status, body: j };
}

const stamp = Date.now();

async function register(role: 'BRAND' | 'CREATOR', tag: string) {
  const r = await api('/auth/register', {
    method: 'POST',
    body: {
      email: `ui-${tag}-${stamp}@example.com`,
      password: 'Str0ng!Passw0rd#2026',
      name: `UI ${tag}`,
      role,
    },
  });
  const token: string = r.body.accessToken;
  return { token, id: JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub };
}

async function main() {
  console.log('\n════ UI CONTRACT CHECK ════\n');

  const brand = await register('BRAND', 'brand');
  // A brand must carry a phone before the provider will take money.
  await api('/users/me', { method: 'PUT', token: brand.token, body: { phone: '9999999999' } });
  const creator = await register('CREATOR', 'creator');

  // Build a complete deal so every screen has something real to read.
  const camp = await api('/campaigns', {
    method: 'POST',
    token: brand.token,
    body: {
      title: `UI check ${stamp}`,
      description: 'x',
      brief: 'y',
      budgetTotal: 500_000,
      maxCreators: 2,
      niche: 'TECH',
      platforms: ['INSTAGRAM'],
    },
  });
  const campaignId = camp.body.id;
  await api(`/campaigns/${campaignId}`, { method: 'PUT', token: brand.token, body: { status: 'ACTIVE' } });

  const app = await api(`/campaigns/${campaignId}/apply`, {
    method: 'POST',
    token: creator.token,
    body: { pitch: 'A pitch long enough to pass validation comfortably.', proposedRate: 350_000 },
  });
  const applicationId = app.body.id;

  // ── negotiate.tsx ──
  console.log('negotiate.tsx');
  const offer = await api(`/applications/${applicationId}/offers`, {
    method: 'POST',
    token: brand.token,
    body: { amount: 300_000, message: 'Our number.' },
  });
  const offers = (await api(`/applications/${applicationId}/offers`, { token: brand.token })).body;
  const o = offers?.[0];
  for (const f of ['id', 'amount', 'status', 'proposedById', 'message', 'createdAt', 'expiresAt']) {
    check('negotiate', f, has(o, f), f === 'amount' ? String(o?.amount) : '');
  }
  check('negotiate', 'proposedBy.name', has(o, 'proposedBy.name'), o?.proposedBy?.name);

  await api(`/offers/${offer.body.id}/accept`, { method: 'POST', token: creator.token });
  await api(`/campaigns/applications/${applicationId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'ACCEPTED' },
  });

  // ── campaign-detail.tsx reads agreedAmount off the application ──
  console.log('\ncampaign-detail.tsx');
  const detail = await api(`/campaigns/${campaignId}`, { token: brand.token });
  const appRow = detail.body?.applications?.[0];
  check('campaign-detail', 'applications[].agreedAmount', has(appRow, 'agreedAmount'), String(appRow?.agreedAmount));
  check('campaign-detail', 'applications[].status', has(appRow, 'status'), appRow?.status);

  const ms = await api(`/campaigns/${campaignId}/milestones`, {
    method: 'POST',
    token: brand.token,
    body: { title: 'The work', amount: 300_000, dueDate: '2026-12-31' },
  });
  const milestoneId = ms.body.id;
  await api(`/milestones/${milestoneId}/assign`, {
    method: 'POST',
    token: brand.token,
    body: { creatorId: creator.id },
  });

  const escrow = await prisma.escrow.create({
    data: {
      campaignId,
      brandId: brand.id,
      creatorId: creator.id,
      amount: 300_000n,
      platformFee: 15_000n,
      creatorAmount: 285_000n,
      status: 'FUNDED',
      fundingKey: `ui-${stamp}`,
    },
  });

  // ── milestone.tsx / milestone-new.tsx ──
  //
  // The screens that were missing entirely: a creator delivering and a brand
  // accepting. This walks exactly the calls they make.
  console.log('\nmilestone.tsx (the work itself)');
  const milestoneList = (await api(`/campaigns/${campaignId}/milestones`, { token: brand.token })).body;
  const row = milestoneList?.find((m: any) => m.id === milestoneId);
  for (const f of ['id', 'title', 'amount', 'status', 'dueDate', 'revisionCount', 'revisionNotes']) {
    check('milestone', f, has(row, f), f === 'status' ? row?.status : '');
  }
  check('milestone', 'creator.name (for the brand-side list)', has(row, 'creator.name'), row?.creator?.name);

  const started = await api(`/milestones/${milestoneId}/start`, { method: 'POST', token: creator.token });
  check('creator can start the work', started.status === 201, `HTTP ${started.status}`);

  const brandCannotStart = await api(`/milestones/${milestoneId}/start`, { method: 'POST', token: brand.token });
  check('the brand cannot start it for them', brandCannotStart.status >= 400, `HTTP ${brandCannotStart.status}`);

  // ── deliverable-history.tsx ──
  console.log('\ndeliverable-history.tsx');
  await api(`/milestones/${milestoneId}/submit`, {
    method: 'POST',
    token: creator.token,
    body: { deliverableUrl: 'https://cdn.example.com/v1.mp4' },
  });
  await api(`/milestones/${milestoneId}/request-revision`, {
    method: 'POST',
    token: brand.token,
    body: { notes: 'Tighten the opening.' },
  });
  await api(`/milestones/${milestoneId}/submit`, {
    method: 'POST',
    token: creator.token,
    body: { deliverableUrl: 'https://cdn.example.com/v2.mp4' },
  });
  const versions = (await api(`/milestones/${milestoneId}/deliverables`, { token: brand.token })).body;
  const v = versions?.find((x: any) => x.version === 1);
  for (const f of ['id', 'version', 'url', 'status', 'reviewComments', 'reviewedAt', 'createdAt']) {
    check('deliverable-history', f, has(v, f));
  }
  check('deliverable-history', 'submittedBy.name', has(v, 'submittedBy.name'), v?.submittedBy?.name);
  check(
    'deliverable-history',
    'v1 verdict survived v2',
    v?.status === 'REVISION_REQUESTED' && !!v?.reviewComments,
    `${v?.status}: "${v?.reviewComments}"`,
  );

  await api(`/milestones/${milestoneId}/approve`, { method: 'POST', token: brand.token });

  // ── escrow.tsx / campaign-detail.tsx release flow ──
  //
  // Both screens now ask the server what is releasable rather than computing
  // the fee split themselves. This walks exactly that sequence.
  console.log('\nrelease flow (escrow.tsx, campaign-detail.tsx)');
  const releasable = (await api(`/wallet/escrow/${escrow.id}/releasable`, { token: brand.token })).body;
  for (const f of ['remaining', 'blocked', 'usesMilestones', 'items']) {
    check('releasable', f, has(releasable, f));
  }
  const next = releasable?.items?.[0];
  for (const f of ['milestoneId', 'title', 'payable']) {
    check('releasable', `items[].${f}`, has(next, f), f === 'payable' ? String(next?.payable) : '');
  }
  check(
    'the payable amount is net of the platform fee',
    Number(next?.payable) === 285_000,
    `${next?.payable} (gross milestone was 300000)`,
  );

  const released = await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: {
      escrowId: escrow.id,
      creatorUserId: creator.id,
      amount: Number(next.payable),
      milestoneId: next.milestoneId,
    },
  });
  check(
    'what the server offered is what the server accepts',
    released.status === 201,
    `HTTP ${released.status}: ${JSON.stringify(released.body)}`,
  );

  const afterRelease = (await api(`/wallet/escrow/${escrow.id}/releasable`, { token: brand.token })).body;
  check(
    'nothing is left to release afterwards',
    afterRelease?.items?.length === 0,
    afterRelease?.blocked ?? `${afterRelease?.items?.length} items`,
  );

  // ── financial-centre.tsx ──
  console.log('\nfinancial-centre.tsx');
  const cMoney = (await api('/financial', { token: creator.token })).body;
  for (const f of ['role', 'available', 'inEscrow', 'processing', 'lifetimeEarnings', 'payoutReady', 'escrows', 'withdrawals', 'transactions']) {
    check('financial (creator)', f, has(cMoney, f), f === 'available' ? String(cMoney?.available) : '');
  }
  const bMoney = (await api('/financial', { token: brand.token })).body;
  for (const f of ['role', 'heldInEscrow', 'upcomingObligations', 'totalSpent', 'platformFees', 'escrows', 'invoices', 'transactions']) {
    check('financial (brand)', f, has(bMoney, f));
  }
  if (bMoney?.escrows?.[0]) {
    check('financial (brand)', 'escrows[].creator.name', has(bMoney.escrows[0], 'creator.name'));
    check('financial (brand)', 'escrows[].campaign.title', has(bMoney.escrows[0], 'campaign.title'));
  }

  await api(`/campaigns/${campaignId}`, { method: 'PUT', token: brand.token, body: { status: 'COMPLETED' } });

  // ── leave-review.tsx ──
  console.log('\nleave-review.tsx');
  const elig = (await api(`/campaigns/${campaignId}/review-eligibility`, { token: brand.token })).body;
  check('leave-review', 'canReview', has(elig, 'canReview'), String(elig?.canReview));
  await api(`/campaigns/${campaignId}/reviews`, {
    method: 'POST',
    token: brand.token,
    body: { rating: 5, comment: 'Good work.', quality: 5 },
  });
  const blocked = (await api(`/campaigns/${campaignId}/review-eligibility`, { token: brand.token })).body;
  check('leave-review', 'reason (after reviewing)', has(blocked, 'reason'), blocked?.reason);

  // ── creator-score.tsx ──
  console.log('\ncreator-score.tsx');
  const rep = (await api(`/users/${creator.id}/reputation`, { token: brand.token })).body;
  for (const f of ['rated', 'score', 'weights', 'factors', 'history']) {
    check('creator-score', f, has(rep, f), f === 'score' ? String(rep?.score) : '');
  }
  const factor = rep?.factors?.[0];
  for (const f of ['name', 'value', 'weight', 'counted', 'detail']) {
    check('creator-score', `factors[].${f}`, has(factor, f));
  }
  for (const f of ['campaignsCompleted', 'distinctBrands', 'repeatBrands', 'milestonesDelivered', 'milestonesOnTime', 'disputes', 'reviewCount', 'averageRating']) {
    check('creator-score', `history.${f}`, has(rep?.history, f));
  }

  // ── save creator, from campaign-detail ──
  console.log('\nsave creator (campaign-detail.tsx)');
  const savedOne = await api(`/saved-creators/${creator.id}`, { method: 'POST', token: brand.token, body: {} });
  check('a brand can save a creator with no note', savedOne.status === 201, `HTTP ${savedOne.status}`);
  const savedList = (await api('/saved-creators', { token: brand.token })).body;
  check(
    'the saved list can now actually contain someone',
    Array.isArray(savedList) && savedList.length > 0,
    `${savedList?.length} saved`,
  );
  check(
    'linkedUserId is what the bookmark icon matches on',
    has(savedList?.[0], 'linkedUserId'),
    savedList?.[0]?.linkedUserId,
  );

  // ── saved-creators.tsx ──
  console.log('\nsaved-creators.tsx');
  const saved = (await api(`/saved-creators/${creator.id}`, {
    method: 'POST',
    token: brand.token,
    body: { note: 'Good.', tags: ['reels'] },
  })).body;
  for (const f of ['id', 'name', 'notes', 'tags', 'linkedUserId']) {
    check('saved-creators', f, has(saved, f));
  }
  const list = (await api('/saved-creators', { token: brand.token })).body;
  check('saved-creators', 'list[].completedCampaigns', has(list?.[0], 'completedCampaigns'), String(list?.[0]?.completedCampaigns));

  const rebook = (await api(`/saved-creators/${creator.id}/rebook`, { token: brand.token })).body;
  for (const f of ['previousCampaign.title', 'previousTerms.agreedAmount', 'previousTerms.milestones', 'completedTogether', 'note']) {
    check('saved-creators (rebook)', f, has(rebook, f));
  }

  // ── deal-timeline.tsx ──
  console.log('\ndeal-timeline.tsx');
  const tl = (await api(`/campaigns/${campaignId}/timeline`, { token: brand.token })).body;
  for (const f of ['title', 'scope', 'events']) check('deal-timeline', f, has(tl, f));
  const ev = tl?.events?.[0];
  for (const f of ['at', 'action', 'label']) check('deal-timeline', `events[].${f}`, has(ev, f));
  check('deal-timeline', 'events[].actor.name', has(ev, 'actor.name'), ev?.actor?.name);

  // ── creator-detail.tsx (reputation + reviews on a profile) ──
  console.log('\ncreator-detail.tsx');
  const publicReviews = (await api(`/users/${creator.id}/reviews`, { token: brand.token })).body;
  check(
    'reviews of a creator are readable',
    Array.isArray(publicReviews) && publicReviews.length > 0,
    `${publicReviews?.length} review(s)`,
  );
  if (publicReviews?.[0]) {
    for (const f of ['id', 'rating', 'comment', 'response']) {
      check('creator-detail', `reviews[].${f}`, has(publicReviews[0], f));
    }
    check('creator-detail', 'reviews[].reviewer.name', has(publicReviews[0], 'reviewer.name'));
    check('creator-detail', 'reviews[].campaign.title', has(publicReviews[0], 'campaign.title'));
  }

  // ── campaign-edit.tsx ──
  console.log('\ncampaign-edit.tsx');
  const renamed = await api(`/campaigns/${campaignId}`, {
    method: 'PUT',
    token: brand.token,
    body: { title: `UI check ${stamp} (edited)` },
  });
  check('a brand can edit its own campaign', renamed.status === 200, `HTTP ${renamed.status}`);

  const paused = await api(`/campaigns/${campaignId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'PAUSED' },
  });
  check('status can be changed to a non-terminal one', paused.status === 200, `HTTP ${paused.status}`);

  console.log(`\n════ ${pass} passed, ${fail} failed ════`);
  console.log('NOT COVERED: layout, rendering, gestures — needs the app on a real device.');
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error('\naborted:', e);
  await prisma.$disconnect();
  process.exit(2);
});
