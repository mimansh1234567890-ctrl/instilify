/**
 * A creator with real s.194-O deductions, so the Tax Center has something true
 * to render.
 *
 * The tax spine was built, tested and shipped without anybody looking at it. The
 * screen that shows a creator what was taken from them renders only when
 * `TdsRecord` rows exist, and on a seeded database there are none — no TAN was
 * configured, so every escrow withheld zero.
 *
 * This drives two deals to the point where a deduction exists. Everything after
 * funding is a real HTTP call by the correct actor: the milestone is started,
 * submitted and approved through the API, and the release is the real
 * `releaseEscrow` — which is what writes the `TdsRecord` and posts to
 * TDS_PAYABLE. Only the funding itself is seeded, because that calls Cashfree
 * and there are no sandbox credentials here. `seedFundedEscrow` derives the
 * split from `splitWithholdings`, so the escrow it writes is priced exactly as
 * funding would have priced it.
 *
 * Two deals rather than one, because the threshold is the interesting part: the
 * first sits under ₹5,00,000 and is deducted nothing, the second crosses it and
 * is deducted at 0.1%. A screen showing only the second would not explain why
 * the first is absent.
 */
import { PrismaClient } from '@prisma/client';

import { seedFundedEscrow } from './seed-escrow';
import { splitWithholdings, tdsBpsFor, financialYearRangeUtc } from '../src/tax/withholding';

const API = 'http://localhost:3001/api';
const prisma = new PrismaClient();

const CREATOR = 'sarah@instilify.com';
const BRAND = 'brand@instilify.com';
const PASSWORD = 'password123';

async function api(path: string, o: any = {}) {
  const r = await fetch(`${API}${path}`, {
    method: o.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(o.token && { Authorization: `Bearer ${o.token}` }),
    },
    ...(o.body !== undefined && { body: JSON.stringify(o.body) }),
  });
  const text = await r.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: r.status, body };
}

async function login(email: string) {
  const r = await api('/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
  if (!r.body?.accessToken) throw new Error(`login failed for ${email}: ${JSON.stringify(r.body)}`);
  const token = r.body.accessToken as string;
  // The login response carries a token and nothing else — the id comes from
  // the claim, which is what every guarded route reads anyway.
  const sub = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;
  return { token, id: sub };
}

/** Gross already credited to this creator this financial year, in paise. */
async function grossThisYear(creatorId: string): Promise<bigint> {
  const { start, end } = financialYearRangeUtc(new Date());
  const agg = await prisma.escrow.aggregate({
    _sum: { amount: true },
    where: {
      creatorId,
      currency: 'INR',
      fundedAt: { gte: start, lt: end },
      status: { in: ['FUNDED', 'PARTIAL_RELEASE', 'RELEASED'] },
    },
  });
  return agg._sum.amount ?? 0n;
}

async function runDeal(
  label: string,
  brand: { token: string; id: string },
  creator: { token: string; id: string },
  amount: bigint,
  stamp: string,
) {
  const campaign = await api('/campaigns', {
    method: 'POST',
    token: brand.token,
    body: {
      title: `${label} — TDS demo`,
      description: 'A deal that exists so the Tax Center has a real deduction to show.',
      budgetTotal: Number(amount),
      niche: 'Lifestyle',
      platforms: ['INSTAGRAM'],
      deliverables: [{ format: 'Instagram Reel', quantity: 1, platform: 'INSTAGRAM' }],
    },
  });
  if (!campaign.body?.id) throw new Error(`campaign failed: ${JSON.stringify(campaign.body)}`);
  const campaignId = campaign.body.id as string;

  // The rate this deal attracts, decided the way funding decides it: against
  // what has already been credited this year, including this deal.
  const profile = await prisma.taxProfile.findUnique({
    where: { userId: creator.id },
    select: { panLast4: true, entityType: true },
  });
  const tdsBps = tdsBpsFor(
    {
      hasPan: Boolean(profile?.panLast4),
      isIndividualOrHuf: profile?.entityType === 'INDIVIDUAL' || profile?.entityType === 'HUF',
      grossCreditedThisYear: await grossThisYear(creator.id),
    },
    amount,
  );
  const rates = { feeBps: 500, gstBps: 1800, tdsBps };
  const split = splitWithholdings(amount, rates);

  const escrow = await seedFundedEscrow(prisma, {
    campaignId,
    brandId: brand.id,
    creatorId: creator.id,
    amount,
    rates,
    fundingKey: `tds-demo-${stamp}-${label}`,
  });

  // One milestone worth the whole deal, so the release settles it outright.
  const milestone = await prisma.milestone.create({
    data: {
      campaignId,
      creatorId: creator.id,
      title: 'The reel',
      description: 'One reel, delivered.',
      amount,
      status: 'PENDING',
      sortOrder: 0,
      dueDate: new Date(Date.now() + 7 * 86_400_000),
    },
  });

  // Everything from here is the real product.
  await api(`/milestones/${milestone.id}/start`, { method: 'POST', token: creator.token });
  await api(`/milestones/${milestone.id}/submit`, {
    method: 'POST',
    token: creator.token,
    body: { deliverableUrl: 'https://cdn.example.com/reel.mp4' },
  });
  const approved = await api(`/milestones/${milestone.id}/approve`, { method: 'POST', token: brand.token });
  if (approved.status >= 400) throw new Error(`approve failed: ${JSON.stringify(approved.body)}`);

  // Ask the server what it will accept rather than recomputing the split here —
  // the client must never do this arithmetic, and neither must a script.
  const offer = await api(`/wallet/escrow/${escrow.id}/releasable`, { token: brand.token });
  const item = offer.body?.items?.[0];
  if (!item) throw new Error(`nothing releasable: ${JSON.stringify(offer.body)}`);

  const released = await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: {
      escrowId: escrow.id,
      creatorUserId: creator.id,
      amount: Number(item.payable),
      milestoneId: item.milestoneId,
    },
  });
  if (released.status >= 400) throw new Error(`release failed: ${JSON.stringify(released.body)}`);

  const r = (v: bigint) => `₹${(Number(v) / 100).toLocaleString('en-IN')}`;
  console.log(
    `  ${label}: ${r(amount)} — fee ${r(split.platformFee)}, GST ${r(split.gstOnFee)}, ` +
      `TDS ${r(split.tds)} at ${tdsBps / 100}%, creator ${r(split.creatorAmount)}`,
  );
  return { tds: split.tds };
}

async function main() {
  const stamp = Date.now().toString(36);
  const brand = await login(BRAND);
  const creator = await login(CREATOR);

  // A PAN on file is the difference between 0.1% and 5%, so the demo has one.
  const pan = await api('/tax', {
    method: 'PUT',
    token: creator.token,
    body: { panNumber: 'ABCPS1234K', legalName: 'Sarah Chen', entityType: 'INDIVIDUAL' },
  });
  if (pan.status >= 400) throw new Error(`PAN failed: ${JSON.stringify(pan.body)}`);
  console.log(`  PAN on file: •••••${pan.body.panLast4}`);

  console.log('\nDeals:');
  // Under the ₹5,00,000 threshold, then past it.
  await runDeal('deal-1', brand, creator, 400_000_00n, stamp);
  await runDeal('deal-2', brand, creator, 250_000_00n, stamp);

  const records = await prisma.tdsRecord.findMany({
    where: { deducteeId: creator.id },
    select: { grossAmount: true, rateBps: true, tdsAmount: true, quarter: true, financialYear: true },
  });
  console.log(`\nTdsRecord rows for ${CREATOR}: ${records.length}`);
  for (const r of records) {
    console.log(
      `  ${r.financialYear} ${r.quarter} — ₹${Number(r.grossAmount) / 100} at ${r.rateBps / 100}% = ₹${Number(r.tdsAmount) / 100}`,
    );
  }
  console.log('\nOpen the app, sign in as sarah@instilify.com / password123, then Documents → Tax Center.');
}

main()
  .catch((e) => {
    console.error('\nFAILED:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
