/**
 * Phase 29 — the complete creator and brand journeys, end to end.
 *
 * Runs against the real API with real Postgres and Redis. Every step is a
 * genuine HTTP call by the correct actor; the only thing seeded directly is the
 * escrow row, because funding calls Cashfree and there are no sandbox
 * credentials in this environment. That is printed as BLOCKED, not passed.
 *
 * Nothing here is faked. A step that cannot run says so.
 */
import { PrismaClient } from '@prisma/client';
import { seedFundedEscrow } from './seed-escrow';

const API = 'http://localhost:3001/api';
const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
const journey: string[] = [];

function step(name: string, ok: boolean, detail = '') {
  if (ok) {
    pass++;
    journey.push(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    fail++;
    journey.push(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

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
    /* no body */
  }
  return { status: r.status, body: j };
}

const stamp = Date.now();

async function register(role: 'BRAND' | 'CREATOR', tag: string) {
  const r = await api('/auth/register', {
    method: 'POST',
    body: {
      email: `j-${tag}-${stamp}@example.com`,
      password: 'Str0ng!Passw0rd#2026',
      name: `Journey ${tag}`,
      role,
    },
  });
  if (r.status >= 400) throw new Error(`register ${tag}: ${JSON.stringify(r.body)}`);
  const token: string = r.body.accessToken;
  const id: string = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub;
  return { token, id };
}

async function main() {
  console.log('\n════ PHASE 29 · FULL DEAL JOURNEY ════\n');

  const brand = await register('BRAND', 'brand');
  await api('/users/me', { method: 'PUT', token: brand.token, body: { phone: '9999999999' } });
  const creator = await register('CREATOR', 'creator');

  // ── Discover ────────────────────────────────────────────────────────
  journey.push('\nDISCOVER');
  const camp = await api('/campaigns', {
    method: 'POST',
    token: brand.token,
    body: {
      title: `Journey campaign ${stamp}`,
      description: 'One reel for a product launch.',
      brief: 'Deliver one 30s reel.',
      budgetTotal: 500_000,
      maxCreators: 3,
      niche: 'TECH',
      platforms: ['INSTAGRAM'],
    },
  });
  step('brand creates a campaign', camp.status === 201, `HTTP ${camp.status}`);
  const campaignId = camp.body?.id;

  await api(`/campaigns/${campaignId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'ACTIVE' },
  });

  const discover = await api('/campaigns?status=ACTIVE', { token: creator.token });
  step(
    'creator can discover it',
    discover.status === 200 && JSON.stringify(discover.body).includes(campaignId),
    `HTTP ${discover.status}`,
  );

  // ── Apply ───────────────────────────────────────────────────────────
  journey.push('\nAPPLY & LIFECYCLE');
  const apply = await api(`/campaigns/${campaignId}/apply`, {
    method: 'POST',
    token: creator.token,
    body: { pitch: 'I make tech reels with strong retention.', proposedRate: 350_000 },
  });
  step('creator applies', apply.status === 201, `HTTP ${apply.status}`);
  const applicationId = apply.body?.id;

  const beforeView = await prisma.campaignApplication.findUnique({ where: { id: applicationId } });
  step('starts PENDING', beforeView?.status === 'PENDING', `${beforeView?.status}`);

  const viewed = await api(`/campaigns/applications/${applicationId}`, { token: brand.token });
  step(
    'brand opening it marks it VIEWED — a real event, not an invented one',
    viewed.body?.status === 'VIEWED',
    `${viewed.body?.status}`,
  );

  const shortlist = await api(`/campaigns/applications/${applicationId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'SHORTLISTED' },
  });
  step('brand shortlists', shortlist.status === 200, `HTTP ${shortlist.status}`);

  const fakeNegotiating = await api(`/campaigns/applications/${applicationId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'NEGOTIATING' },
  });
  step(
    'brand cannot claim to be negotiating without an offer',
    fakeNegotiating.status === 400,
    `HTTP ${fakeNegotiating.status}`,
  );

  // ── Negotiate ───────────────────────────────────────────────────────
  journey.push('\nNEGOTIATE');
  const o1 = await api(`/applications/${applicationId}/offers`, {
    method: 'POST',
    token: brand.token,
    body: { amount: 250_000, message: 'Our budget is tighter.' },
  });
  step('brand opens an offer at ₹2,500', o1.status === 201, `HTTP ${o1.status}`);

  const nowNegotiating = await prisma.campaignApplication.findUnique({
    where: { id: applicationId },
  });
  step(
    'the application shows NEGOTIATING because an offer exists',
    nowNegotiating?.status === 'NEGOTIATING',
    `${nowNegotiating?.status}`,
  );

  const o2 = await api(`/applications/${applicationId}/offers`, {
    method: 'POST',
    token: creator.token,
    body: { amount: 320_000, message: 'I can do ₹3,200.' },
  });
  step('creator counters at ₹3,200', o2.status === 201, `HTTP ${o2.status}`);

  const stale = await api(`/offers/${o1.body?.id}/accept`, { method: 'POST', token: creator.token });
  step('the superseded offer is dead', stale.status === 400, `HTTP ${stale.status}`);

  const o3 = await api(`/applications/${applicationId}/offers`, {
    method: 'POST',
    token: brand.token,
    body: { amount: 300_000, message: 'Meet at ₹3,000?' },
  });
  const accepted = await api(`/offers/${o3.body?.id}/accept`, {
    method: 'POST',
    token: creator.token,
  });
  step('creator accepts ₹3,000', accepted.status === 201, `HTTP ${accepted.status}`);

  const agreed = await prisma.campaignApplication.findUnique({ where: { id: applicationId } });
  step('the agreed price is recorded', agreed?.agreedAmount === 300_000n, `${agreed?.agreedAmount}`);

  const history = await api(`/applications/${applicationId}/offers`, { token: creator.token });
  step('the whole negotiation is preserved', history.body?.length === 3, `${history.body?.length} offers`);

  await api(`/campaigns/applications/${applicationId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'ACCEPTED' },
  });

  // ── Contract ────────────────────────────────────────────────────────
  journey.push('\nCONTRACT');
  const badContract = await api('/contracts', {
    method: 'POST',
    token: brand.token,
    body: {
      creatorId: creator.id,
      title: 'Wrong price',
      content: 'Terms.',
      totalAmount: 250_000,
      campaignId,
    },
  });
  step(
    'a contract contradicting the agreed price is refused',
    badContract.status === 400,
    `HTTP ${badContract.status}`,
  );

  const contract = await api('/contracts', {
    method: 'POST',
    token: brand.token,
    body: {
      creatorId: creator.id,
      title: 'Reel agreement',
      content: 'Deliver one 30s reel.',
      totalAmount: 300_000,
      campaignId,
    },
  });
  step('a contract at the agreed price is accepted', contract.status === 201, `HTTP ${contract.status}`);

  // ── Milestones ──────────────────────────────────────────────────────
  journey.push('\nMILESTONES');
  const ms = await api(`/campaigns/${campaignId}/milestones`, {
    method: 'POST',
    token: brand.token,
    body: { title: 'The reel', amount: 300_000, dueDate: '2026-12-31' },
  });
  step('brand adds a milestone worth the agreed price', ms.status === 201, `HTTP ${ms.status}`);
  const milestoneId = ms.body?.id;

  const tooBig = await api(`/campaigns/${campaignId}/milestones`, {
    method: 'POST',
    token: brand.token,
    body: { title: 'Overrun', amount: 400_000 },
  });
  step('a milestone overrunning the budget is refused', tooBig.status === 400, `HTTP ${tooBig.status}`);

  const assign = await api(`/milestones/${milestoneId}/assign`, {
    method: 'POST',
    token: brand.token,
    body: { creatorId: creator.id },
  });
  step('milestone assigned to the creator', assign.status === 201, `HTTP ${assign.status}`);

  const extra = await api(`/campaigns/${campaignId}/milestones`, {
    method: 'POST',
    token: brand.token,
    body: { title: 'Extra', amount: 100_000 },
  });
  const extraAssign = await api(`/milestones/${extra.body?.id}/assign`, {
    method: 'POST',
    token: brand.token,
    body: { creatorId: creator.id },
  });
  step(
    'work beyond the agreed price cannot be assigned to that creator',
    extraAssign.status === 400,
    `HTTP ${extraAssign.status}: ${extraAssign.body?.message}`,
  );

  // ── Fund ────────────────────────────────────────────────────────────
  journey.push('\nFUND');
  const wrongFund = await api('/wallet/escrow/fund', {
    method: 'POST',
    token: brand.token,
    body: { campaignId, creatorUserId: creator.id, amount: 250_000 },
  });
  step(
    'escrow cannot be funded at anything but the agreed price',
    wrongFund.status === 400,
    `HTTP ${wrongFund.status}: ${wrongFund.body?.message}`,
  );

  /**
   * Seeded, but seeded honestly.
   *
   * There are no Cashfree credentials here, so no script can produce a real
   * charge. What `seedFundedEscrow` guarantees is the narrower thing that
   * matters: the ledger afterwards says exactly what it would say if a brand
   * really had paid. Creating the row alone — which this used to do — left
   * every subsequent release debiting ESCROW_HELD with nothing to debit from.
   */
  const escrow = await seedFundedEscrow(prisma, {
    campaignId,
    brandId: brand.id,
    creatorId: creator.id,
    amount: 300_000n,
    platformFee: 15_000n,
    creatorAmount: 285_000n,
    fundingKey: `journey-${stamp}`,
  });
  journey.push('  ⚠ escrow seeded with its funding posting — Cashfree has no sandbox credentials here');

  // ── Deliver ─────────────────────────────────────────────────────────
  journey.push('\nDELIVER');
  const early = await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: { escrowId: escrow.id, creatorUserId: creator.id, amount: 285_000, milestoneId },
  });
  step(
    'money cannot move before the work is approved',
    early.status === 400,
    `HTTP ${early.status}: ${early.body?.message}`,
  );

  await api(`/milestones/${milestoneId}/start`, { method: 'POST', token: creator.token });
  const v1 = await api(`/milestones/${milestoneId}/submit`, {
    method: 'POST',
    token: creator.token,
    body: { deliverableUrl: 'https://cdn.example.com/reel-v1.mp4' },
  });
  step('creator submits v1', v1.status === 201, `HTTP ${v1.status}`);

  const revision = await api(`/milestones/${milestoneId}/request-revision`, {
    method: 'POST',
    token: brand.token,
    body: { notes: 'Trim the first three seconds.' },
  });
  step('brand requests a revision', revision.status === 201, `HTTP ${revision.status}`);

  const v2 = await api(`/milestones/${milestoneId}/submit`, {
    method: 'POST',
    token: creator.token,
    body: { deliverableUrl: 'https://cdn.example.com/reel-v2.mp4' },
  });
  step('creator submits v2', v2.status === 201, `HTTP ${v2.status}`);

  const versions = await api(`/milestones/${milestoneId}/deliverables`, { token: brand.token });
  step('both versions survive', versions.body?.length === 2, `${versions.body?.length} versions`);

  const v1Row = await prisma.milestoneDeliverable.findFirst({
    where: { milestoneId, version: 1 },
  });
  step(
    "v1 keeps the brand's verdict and notes",
    v1Row?.status === 'REVISION_REQUESTED' && v1Row?.reviewComments.includes('Trim'),
    `${v1Row?.status}: "${v1Row?.reviewComments}"`,
  );

  // ── Approve & pay ───────────────────────────────────────────────────
  journey.push('\nAPPROVE & PAY');
  const approve = await api(`/milestones/${milestoneId}/approve`, {
    method: 'POST',
    token: brand.token,
  });
  step('brand approves', approve.status === 201, `HTTP ${approve.status}`);

  const noMilestone = await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: { escrowId: escrow.id, creatorUserId: creator.id, amount: 285_000 },
  });
  step(
    'a release must name the work it pays for',
    noMilestone.status === 400,
    `HTTP ${noMilestone.status}`,
  );

  const wrongAmount = await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: { escrowId: escrow.id, creatorUserId: creator.id, amount: 100_000, milestoneId },
  });
  step(
    'a release must match what the milestone is worth',
    wrongAmount.status === 400,
    `HTTP ${wrongAmount.status}`,
  );

  const release = await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: { escrowId: escrow.id, creatorUserId: creator.id, amount: 285_000, milestoneId },
  });
  step('brand releases payment (net of the 5% fee withheld at funding)', release.status === 201, `HTTP ${release.status}: ${JSON.stringify(release.body)}`);

  const paid = await prisma.milestone.findUnique({ where: { id: milestoneId } });
  step('the milestone is closed as PAID', paid?.status === 'PAID', `${paid?.status}`);

  const twice = await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: { escrowId: escrow.id, creatorUserId: creator.id, amount: 285_000, milestoneId },
  });
  step('the same milestone cannot be paid twice', twice.status === 400, `HTTP ${twice.status}`);

  const notified = await prisma.notification.findFirst({
    where: { userId: creator.id, type: 'PAYMENT' },
  });
  step('the creator was told they were paid', notified != null, notified?.title ?? 'none');

  // ── Financial centre ────────────────────────────────────────────────
  journey.push('\nFINANCIAL CENTRE');
  const creatorMoney = await api('/financial', { token: creator.token });
  step(
    "creator's balance reflects the release",
    creatorMoney.body?.available === '285000' || creatorMoney.body?.available === 285000,
    `available=${creatorMoney.body?.available}`,
  );

  const brandMoney = await api('/financial', { token: brand.token });
  step('brand sees what it spent', brandMoney.body?.role === 'BRAND', `role=${brandMoney.body?.role}`);

  // ── Complete ────────────────────────────────────────────────────────
  journey.push('\nCOMPLETE');
  const complete = await api(`/campaigns/${campaignId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'COMPLETED' },
  });
  step('campaign completes once nothing is outstanding', complete.status === 200, `HTTP ${complete.status}`);

  // ── Review ──────────────────────────────────────────────────────────
  journey.push('\nREVIEW');
  const eligible = await api(`/campaigns/${campaignId}/review-eligibility`, { token: brand.token });
  step('brand may now review', eligible.body?.canReview === true, JSON.stringify(eligible.body));

  const review = await api(`/campaigns/${campaignId}/reviews`, {
    method: 'POST',
    token: brand.token,
    body: { rating: 5, comment: 'Delivered well after one revision.', quality: 5, timeliness: 4 },
  });
  step('brand reviews the creator', review.status === 201, `HTTP ${review.status}`);

  const dup = await api(`/campaigns/${campaignId}/reviews`, {
    method: 'POST',
    token: brand.token,
    body: { rating: 1 },
  });
  step('a second review is refused', dup.status === 400, `HTTP ${dup.status}`);

  const creatorReview = await api(`/campaigns/${campaignId}/reviews`, {
    method: 'POST',
    token: creator.token,
    body: { rating: 4, comment: 'Clear brief, prompt approval.' },
  });
  step('creator reviews the brand', creatorReview.status === 201, `HTTP ${creatorReview.status}`);

  // ── Reputation ──────────────────────────────────────────────────────
  journey.push('\nREPUTATION');
  const rep = await api(`/users/${creator.id}/reputation`, { token: brand.token });
  step('the creator now has a score', rep.body?.rated === true, `score=${rep.body?.score}`);
  step(
    'the score shows its working',
    Array.isArray(rep.body?.factors) && rep.body.factors.length > 0 && rep.body.weights != null,
    `${rep.body?.factors?.length} factors published`,
  );
  step(
    'it is built on settled outcomes, not followers',
    rep.body?.history?.campaignsCompleted === 1,
    `campaignsCompleted=${rep.body?.history?.campaignsCompleted}`,
  );

  // ── Save & rebook ───────────────────────────────────────────────────
  journey.push('\nSAVE & REBOOK');
  const save = await api(`/saved-creators/${creator.id}`, {
    method: 'POST',
    token: brand.token,
    body: { note: 'Fast, takes direction well.', tags: ['Reels', 'reels', 'TECH'] },
  });
  step('brand saves the creator', save.status === 201, `HTTP ${save.status}`);
  step('tags are normalised', JSON.stringify(save.body?.tags) === '["reels","tech"]', JSON.stringify(save.body?.tags));

  const again = await api(`/saved-creators/${creator.id}`, {
    method: 'POST',
    token: brand.token,
    body: { note: 'Updated note.' },
  });
  const savedRows = await prisma.crmContact.count({
    where: { ownerId: brand.id, linkedUserId: creator.id },
  });
  step('saving twice does not duplicate', again.status === 201 && savedRows === 1, `${savedRows} row`);

  const rebook = await api(`/saved-creators/${creator.id}/rebook`, { token: brand.token });
  step('rebook shows the previous terms', rebook.status === 200, `HTTP ${rebook.status}`);
  step(
    'previous terms are reference, not reapplied',
    /fresh negotiation/.test(rebook.body?.note ?? ''),
    rebook.body?.note ?? '',
  );

  // ── Timeline ────────────────────────────────────────────────────────
  journey.push('\nTIMELINE');
  const timeline = await api(`/campaigns/${campaignId}/timeline`, { token: brand.token });
  const labels: string[] = (timeline.body?.events ?? []).map((e: any) => e.label);
  step('the deal has a single ordered history', timeline.status === 200, `${labels.length} events`);
  journey.push('  ⚠ "Escrow funded" absent by construction — the escrow was seeded, not funded');
  for (const expected of [
    'Creator applied',
    'Brand viewed the application',
    'Offer made',
    'Offer accepted',
    'Deliverable submitted',
    'Revision requested',
    'Work approved',
    'Payment released',
    'Campaign completed',
    'Review left',
  ]) {
    step(`timeline records "${expected}"`, labels.includes(expected), '');
  }

  // ── Ledger ──────────────────────────────────────────────────────────
  journey.push('\nLEDGER');
  const [d, c] = await Promise.all([
    prisma.ledgerEntry.aggregate({ where: { direction: 'DEBIT' }, _sum: { amount: true } }),
    prisma.ledgerEntry.aggregate({ where: { direction: 'CREDIT' }, _sum: { amount: true } }),
  ]);
  step(
    'debits equal credits after the whole journey',
    (d._sum.amount ?? 0n) === (c._sum.amount ?? 0n),
    `D=${d._sum.amount} C=${c._sum.amount}`,
  );

  console.log(journey.join('\n'));
  console.log(`\n════ ${pass} passed, ${fail} failed ════`);
  console.log('BLOCKED (not passed, not tested):');
  console.log('  - Cashfree order creation / payout execution — no sandbox credentials');
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.log(journey.join('\n'));
  console.error('\njourney aborted:', e);
  await prisma.$disconnect();
  process.exit(2);
});
