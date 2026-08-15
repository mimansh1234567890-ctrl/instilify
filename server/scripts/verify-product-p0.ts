/**
 * Live verification of the product-audit P0 work.
 *
 * Runs against the real running API with real Postgres. Escrow rows are seeded
 * directly because funding calls Cashfree, which has no credentials here — the
 * funding *guard* is still exercised over HTTP, since it runs before the
 * provider is touched. Nothing is faked: anything that cannot be executed is
 * printed as BLOCKED rather than passed.
 */
import { PrismaClient } from '@prisma/client';

const API = 'http://localhost:3001/api';
const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
const blocked: string[] = [];

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    pass++;
    console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function api(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token && { Authorization: `Bearer ${opts.token}` }),
    },
    ...(opts.body !== undefined && { body: JSON.stringify(opts.body) }),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* empty body */
  }
  return { status: res.status, body: json };
}

const stamp = Date.now();

async function register(role: 'BRAND' | 'CREATOR', tag: string) {
  const email = `p0-${tag}-${stamp}@example.com`;
  const res = await api('/auth/register', {
    method: 'POST',
    body: {
      email,
      password: 'Str0ng!Passw0rd#2026',
      name: `P0 ${tag}`,
      role,
    },
  });
  if (res.status !== 201 && res.status !== 200) {
    throw new Error(`register ${tag} failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  // Register returns tokens only — the id comes from the JWT subject.
  const token: string = res.body.accessToken;
  const id: string = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub;
  return { id, token, email };
}

async function main() {
  console.log('\n=== Live verification: product audit P0 ===\n');

  const brand = await register('BRAND', 'brand');
  // Funding needs a phone on file: the provider will not create an order
  // without a customer phone.
  await api('/users/me', { method: 'PUT', token: brand.token, body: { phone: '9999999999' } });
  const creator = await register('CREATOR', 'creator');
  const outsider = await register('BRAND', 'outsider');
  console.log(`  actors: brand=${brand.id} creator=${creator.id} outsider=${outsider.id}\n`);

  // ── 1. Negotiation ────────────────────────────────────────────────────
  console.log('1. Negotiation as objects (P0-PRODUCT-1)');

  const campaignRes = await api('/campaigns', {
    method: 'POST',
    token: brand.token,
    body: {
      title: `P0 verification ${stamp}`,
      description: 'Live check of the product audit P0 items.',
      brief: 'Deliver one reel.',
      budgetTotal: 500_000,
      maxCreators: 5,
      niche: 'TECH',
      platforms: ['INSTAGRAM'],
    },
  });
  if (campaignRes.status >= 400) throw new Error(`campaign: ${JSON.stringify(campaignRes.body)}`);
  const campaignId = campaignRes.body.id;

  // Campaigns are created as drafts; applications need it open.
  const activate = await api(`/campaigns/${campaignId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'ACTIVE' },
  });
  if (activate.status >= 400) throw new Error(`activate: ${JSON.stringify(activate.body)}`);

  const applyRes = await api(`/campaigns/${campaignId}/apply`, {
    method: 'POST',
    token: creator.token,
    body: { pitch: 'I would like to make this reel for you.', proposedRate: 300_000 },
  });
  if (applyRes.status >= 400) throw new Error(`apply: ${JSON.stringify(applyRes.body)}`);
  const applicationId = applyRes.body.id;

  const lowball = await api(`/applications/${applicationId}/offers`, {
    method: 'POST',
    token: brand.token,
    body: { amount: 200_000, message: 'Can you do it for this?' },
  });
  check('brand can open an offer', lowball.status === 201, `HTTP ${lowball.status}`);

  const selfAccept = await api(`/offers/${lowball.body?.id}/accept`, {
    method: 'POST',
    token: brand.token,
  });
  check(
    'nobody can accept their own offer',
    selfAccept.status === 400 && /your own offer/.test(selfAccept.body?.message ?? ''),
    `HTTP ${selfAccept.status}`,
  );

  const counter = await api(`/applications/${applicationId}/offers`, {
    method: 'POST',
    token: creator.token,
    body: { amount: 300_000, message: 'This is my rate.' },
  });
  check('creator can counter', counter.status === 201, `HTTP ${counter.status}`);

  const staleAccept = await api(`/offers/${lowball.body?.id}/accept`, {
    method: 'POST',
    token: creator.token,
  });
  check(
    'the superseded offer can no longer be accepted',
    staleAccept.status === 400,
    `HTTP ${staleAccept.status}: ${staleAccept.body?.message}`,
  );

  const live = await prisma.offer.count({ where: { applicationId, status: 'PENDING' } });
  check('exactly one live offer exists', live === 1, `${live} PENDING`);

  const outsiderRead = await api(`/applications/${applicationId}/offers`, { token: outsider.token });
  check('an outsider cannot read the negotiation', outsiderRead.status === 404, `HTTP ${outsiderRead.status}`);

  const accept = await api(`/offers/${counter.body?.id}/accept`, {
    method: 'POST',
    token: brand.token,
  });
  check('the other party can accept', accept.status === 201 || accept.status === 200, `HTTP ${accept.status}`);

  const app = await prisma.campaignApplication.findUnique({ where: { id: applicationId } });
  check(
    'the accepted price lands on the application',
    app?.agreedAmount === 300_000n,
    `agreedAmount=${app?.agreedAmount}`,
  );

  // ── 2. Reconciliation ─────────────────────────────────────────────────
  console.log('\n2. Deal reconciliation (P0-PRODUCT-2)');

  const underfund = await api('/wallet/escrow/fund', {
    method: 'POST',
    token: brand.token,
    body: { campaignId, creatorUserId: creator.id, amount: 200_000 },
  });
  check(
    'escrow cannot be funded below the agreed price',
    underfund.status === 400 && /agreed price/.test(underfund.body?.message ?? ''),
    `HTTP ${underfund.status}: ${underfund.body?.message}`,
  );

  const subPaise = await api('/wallet/escrow/fund', {
    method: 'POST',
    token: brand.token,
    body: { campaignId, creatorUserId: creator.id, amount: 300_000.5 },
  });
  check(
    'sub-paise funding is refused, not rounded',
    subPaise.status === 400,
    `HTTP ${subPaise.status}: ${subPaise.body?.message}`,
  );

  const acceptApp = await api(`/campaigns/applications/${applicationId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'ACCEPTED' },
  });
  check('the application is accepted', acceptApp.status === 200, `HTTP ${acceptApp.status}`);

  const overBudget = await api(`/campaigns/${campaignId}/milestones`, {
    method: 'POST',
    token: brand.token,
    body: { title: 'Overrun', amount: 600_000 },
  });
  check(
    'milestones cannot overrun the campaign budget',
    overBudget.status === 400 && /unallocated|fully allocated/.test(overBudget.body?.message ?? ''),
    `HTTP ${overBudget.status}: ${overBudget.body?.message}`,
  );

  const msRes = await api(`/campaigns/${campaignId}/milestones`, {
    method: 'POST',
    token: brand.token,
    body: { title: 'The reel', amount: 300_000 },
  });
  check('a milestone within budget is accepted', msRes.status === 201, `HTTP ${msRes.status}`);
  const milestoneId = msRes.body?.id;

  const secondOverrun = await api(`/campaigns/${campaignId}/milestones`, {
    method: 'POST',
    token: brand.token,
    body: { title: 'And another', amount: 300_000 },
  });
  check(
    'the budget check counts what is already allocated',
    secondOverrun.status === 400,
    `HTTP ${secondOverrun.status}: ${secondOverrun.body?.message}`,
  );

  await api(`/milestones/${milestoneId}/assign`, {
    method: 'POST',
    token: brand.token,
    body: { creatorId: creator.id },
  });

  // Escrow is seeded directly: funding calls Cashfree, which is unconfigured
  // here. The guard above is the part that runs before the provider.
  const escrow = await prisma.escrow.create({
    data: {
      campaignId,
      brandId: brand.id,
      creatorId: creator.id,
      amount: 300_000n,
      platformFee: 15_000n,
      creatorAmount: 285_000n,
      releasedAmount: 0n,
      status: 'FUNDED',
      fundingKey: `p0-verify-${stamp}`,
    },
  });

  // Naming the milestone, because a release must settle a specific piece of
  // work. This script predated that rule and sent no milestone, so it was
  // getting its 400 for a missing field rather than for unapproved work —
  // passing for the wrong reason, then failing once the field became required.
  const earlyRelease = await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: { escrowId: escrow.id, creatorUserId: creator.id, amount: 285_000, milestoneId },
  });
  check(
    'money cannot be released before any work is approved',
    earlyRelease.status === 400 && /approve/i.test(earlyRelease.body?.message ?? ''),
    `HTTP ${earlyRelease.status}: ${earlyRelease.body?.message}`,
  );

  const afterRefusal = await prisma.escrow.findUnique({ where: { id: escrow.id } });
  check(
    'the refused release moved nothing',
    afterRefusal?.releasedAmount === 0n && afterRefusal?.status === 'FUNDED',
    `released=${afterRefusal?.releasedAmount} status=${afterRefusal?.status}`,
  );

  // ── 2b. The contract says the same number ─────────────────────────────
  console.log('\n2b. Contract joined to the agreed price');

  const hijack = await api('/contracts', {
    method: 'POST',
    token: outsider.token,
    body: {
      creatorId: creator.id,
      title: 'Hijack',
      content: 'Terms drafted by an unrelated brand.',
      totalAmount: 300_000,
      campaignId,
    },
  });
  check(
    'an unrelated brand cannot attach a contract to this campaign',
    hijack.status === 404,
    `HTTP ${hijack.status}: ${hijack.body?.message}`,
  );

  const wrongPrice = await api('/contracts', {
    method: 'POST',
    token: brand.token,
    body: {
      creatorId: creator.id,
      title: 'Contradicts the offer',
      content: 'Deliver one reel.',
      totalAmount: 250_000,
      campaignId,
    },
  });
  check(
    'a contract cannot state a price the creator never agreed to',
    wrongPrice.status === 400 && /has to say the same/.test(wrongPrice.body?.message ?? ''),
    `HTTP ${wrongPrice.status}: ${wrongPrice.body?.message}`,
  );

  const rightPrice = await api('/contracts', {
    method: 'POST',
    token: brand.token,
    body: {
      creatorId: creator.id,
      title: 'Matches the offer',
      content: 'Deliver one reel.',
      totalAmount: 300_000,
      campaignId,
    },
  });
  check(
    'a contract at the agreed price is accepted',
    rightPrice.status === 201,
    `HTTP ${rightPrice.status}: ${rightPrice.body?.message}`,
  );

  const editAway = await api(`/contracts/${rightPrice.body?.id}`, {
    method: 'PUT',
    token: brand.token,
    body: { totalAmount: 250_000 },
  });
  check(
    'the price cannot be edited away afterwards',
    editAway.status === 400,
    `HTTP ${editAway.status}: ${editAway.body?.message}`,
  );

  // ── 3. Deliverable versions ───────────────────────────────────────────
  console.log('\n3. Deliverable versions (P0-PRODUCT-3)');

  await api(`/milestones/${milestoneId}/start`, { method: 'POST', token: creator.token });

  const first = await api(`/milestones/${milestoneId}/submit`, {
    method: 'POST',
    token: creator.token,
    body: { deliverableUrl: 'https://cdn.example.com/v1.mp4' },
  });
  check('first submission accepted', first.status === 201, `HTTP ${first.status}`);

  await api(`/milestones/${milestoneId}/request-revision`, {
    method: 'POST',
    token: brand.token,
    body: { notes: 'Please cut the intro by five seconds.' },
  });

  const second = await api(`/milestones/${milestoneId}/submit`, {
    method: 'POST',
    token: creator.token,
    body: { deliverableUrl: 'https://cdn.example.com/v2.mp4' },
  });
  check('resubmission accepted', second.status === 201, `HTTP ${second.status}`);

  const versions = await prisma.milestoneDeliverable.findMany({
    where: { milestoneId },
    orderBy: { version: 'asc' },
  });
  check(
    'the first submission survived the second',
    versions.length === 2 && versions[0].url === 'https://cdn.example.com/v1.mp4',
    `${versions.length} versions: ${versions.map((v) => `v${v.version}`).join(', ')}`,
  );

  const history = await api(`/milestones/${milestoneId}/deliverables`, { token: brand.token });
  check(
    'the brand can read the version history',
    history.status === 200 && history.body?.length === 2,
    `HTTP ${history.status}, ${history.body?.length} rows`,
  );

  const outsiderHistory = await api(`/milestones/${milestoneId}/deliverables`, {
    token: outsider.token,
  });
  check(
    'an outsider cannot read it',
    outsiderHistory.status === 404,
    `HTTP ${outsiderHistory.status}`,
  );

  // ── 4. Release after approval, and campaign closure ───────────────────
  console.log('\n4. Release after approval, and closing the campaign');

  const approve = await api(`/milestones/${milestoneId}/approve`, {
    method: 'POST',
    token: brand.token,
  });
  check('brand approves the work', approve.status === 201, `HTTP ${approve.status}`);

  const closeEarly = await api(`/campaigns/${campaignId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'COMPLETED' },
  });
  check(
    'the campaign cannot be closed while escrow still holds money',
    closeEarly.status === 400 && /still holds/.test(closeEarly.body?.message ?? ''),
    `HTTP ${closeEarly.status}: ${closeEarly.body?.message}`,
  );

  // The server decides what is releasable and for exactly how much — the same
  // call the app makes, rather than this script reimplementing the fee split.
  const releasable = await api(`/wallet/escrow/${escrow.id}/releasable`, { token: brand.token });
  const next = releasable.body?.items?.[0];
  check(
    'the server names the approved milestone as releasable',
    !!next?.milestoneId,
    JSON.stringify(releasable.body)?.slice(0, 160),
  );

  const release = await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: {
      escrowId: escrow.id,
      creatorUserId: creator.id,
      amount: Number(next?.amount ?? 285_000),
      milestoneId: next?.milestoneId ?? milestoneId,
    },
  });
  check('release goes through once the work is approved', release.status === 201, `HTTP ${release.status}: ${JSON.stringify(release.body)}`);

  const paidMilestone = await prisma.milestone.findUnique({ where: { id: milestoneId } });
  check(
    'the settled escrow closed the milestone it paid for',
    paidMilestone?.status === 'PAID',
    `status=${paidMilestone?.status}`,
  );

  const closeNow = await api(`/campaigns/${campaignId}`, {
    method: 'PUT',
    token: brand.token,
    body: { status: 'COMPLETED' },
  });
  check('the campaign closes once nothing is outstanding', closeNow.status === 200, `HTTP ${closeNow.status}: ${closeNow.body?.message}`);

  // ── 5. Ledger integrity ───────────────────────────────────────────────
  console.log('\n5. Ledger');
  const legs = await prisma.ledgerEntry.aggregate({ _sum: { amount: true } });
  const debits = await prisma.ledgerEntry.aggregate({
    where: { direction: 'DEBIT' },
    _sum: { amount: true },
  });
  const credits = await prisma.ledgerEntry.aggregate({
    where: { direction: 'CREDIT' },
    _sum: { amount: true },
  });
  check(
    'debits equal credits across the whole ledger',
    (debits._sum.amount ?? 0n) === (credits._sum.amount ?? 0n),
    `D=${debits._sum.amount} C=${credits._sum.amount} (total legs ${legs._sum.amount})`,
  );

  blocked.push('Cashfree order creation / payout execution — no sandbox credentials in .env');

  console.log(`\n=== ${pass} passed, ${fail} failed ===`);
  if (blocked.length) {
    console.log('BLOCKED (not passed, not tested):');
    for (const b of blocked) console.log(`  - ${b}`);
  }
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error('\nverification aborted:', e);
  await prisma.$disconnect();
  process.exit(2);
});
