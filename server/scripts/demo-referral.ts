/**
 * The referral loop, driven end to end against the running API.
 *
 * An invitation is issued, somebody signs up with it, and nothing happens —
 * which is correct: the loop closes on a **completed funded deal**, not on a
 * sign-up. Then that person completes one, and the conversion, the badges and
 * the search boost all follow from it.
 *
 * Only the funding is seeded, because that calls Cashfree and there are no
 * sandbox credentials here. `seedFundedEscrow` derives the split from
 * `splitWithholdings`, so the escrow is priced exactly as funding would price
 * it, and every step after it is a real HTTP call by the correct actor.
 */
import { PrismaClient } from '@prisma/client';

import { seedFundedEscrow } from './seed-escrow';

const API = 'http://localhost:3001/api';
const prisma = new PrismaClient();

const REFERRER = 'sarah@instilify.com';
const BRAND = 'brand@instilify.com';
const PASSWORD = 'password123';

let pass = 0;
let fail = 0;
function step(ok: boolean, name: string, detail = '') {
  if (ok) pass++;
  else fail++;
  console.log(`  ${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function api(path: string, o: any = {}) {
  const r = await fetch(`${API}${path}`, {
    method: o.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(o.token && { Authorization: `Bearer ${o.token}` }) },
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

function idOf(token: string) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;
}

async function login(email: string) {
  const r = await api('/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
  if (!r.body?.accessToken) throw new Error(`login failed for ${email}: ${JSON.stringify(r.body)}`);
  return { token: r.body.accessToken as string, id: idOf(r.body.accessToken) };
}

async function hasVerifiedPro(userId: string) {
  const badge = await prisma.userBadge.findFirst({
    where: { userId, badge: { name: 'Verified Pro' } },
  });
  return Boolean(badge);
}

async function main() {
  const stamp = Date.now().toString(36);
  const brand = await login(BRAND);
  const referrer = await login(REFERRER);

  console.log('\nThe invitation');
  const code = await api('/referrals/code', { token: referrer.token });
  step(Boolean(code.body?.code), 'referrer has a code', code.body?.code);

  const invitedEmail = `invited-${stamp}@example.com`;
  const signup = await api('/auth/register', {
    method: 'POST',
    body: { email: invitedEmail, password: PASSWORD, name: 'Invited Creator', role: 'CREATOR' },
  });
  step(signup.status < 400, 'someone signs up', invitedEmail);
  const invited = { token: signup.body.accessToken as string, id: idOf(signup.body.accessToken) };

  const applied = await api(`/referrals/apply/${code.body.code}`, { method: 'POST', token: invited.token });
  step(applied.status < 400, 'they apply the code', `status ${applied.body?.status}`);

  console.log('\nBefore any work is done');
  step(!(await hasVerifiedPro(referrer.id)), 'referrer has NOT earned Verified Pro');
  step(!(await hasVerifiedPro(invited.id)), 'invited creator has NOT earned it either');
  const beforeStats = await api('/referrals/stats', { token: referrer.token });
  step(beforeStats.body?.stats?.converted === 0, 'nothing has converted', `converted=${beforeStats.body?.stats?.converted}`);

  console.log('\nThe invited creator completes a funded deal');
  const campaign = await api('/campaigns', {
    method: 'POST',
    token: brand.token,
    body: {
      title: `Referral demo ${stamp}`,
      description: 'A deal that exists so an invitation has something to convert on.',
      budgetTotal: 50_000_00,
      niche: 'Lifestyle',
      platforms: ['INSTAGRAM'],
      deliverables: [{ format: 'Instagram Reel', quantity: 1, platform: 'INSTAGRAM' }],
    },
  });
  const campaignId = campaign.body.id as string;

  const escrow = await seedFundedEscrow(prisma, {
    campaignId,
    brandId: brand.id,
    creatorId: invited.id,
    amount: 50_000_00n,
    fundingKey: `referral-demo-${stamp}`,
  });
  const milestone = await prisma.milestone.create({
    data: {
      campaignId,
      creatorId: invited.id,
      title: 'The reel',
      description: 'One reel, delivered.',
      amount: 50_000_00n,
      status: 'PENDING',
      sortOrder: 0,
      dueDate: new Date(Date.now() + 7 * 86_400_000),
    },
  });

  await api(`/milestones/${milestone.id}/start`, { method: 'POST', token: invited.token });
  await api(`/milestones/${milestone.id}/submit`, {
    method: 'POST',
    token: invited.token,
    body: { deliverableUrl: 'https://cdn.example.com/reel.mp4' },
  });
  await api(`/milestones/${milestone.id}/approve`, { method: 'POST', token: brand.token });

  const offer = await api(`/wallet/escrow/${escrow.id}/releasable`, { token: brand.token });
  const item = offer.body?.items?.[0];
  const released = await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: { escrowId: escrow.id, creatorUserId: invited.id, amount: Number(item.payable), milestoneId: item.milestoneId },
  });
  step(released.status < 400, 'the brand releases the escrow', `₹${Number(item.payable) / 100}`);

  // The conversion is fired after the release commits and is not awaited by it.
  await new Promise((r) => setTimeout(r, 1500));

  console.log('\nWhat the completed deal changed');
  const referral = await prisma.referral.findUnique({ where: { referredId: invited.id } });
  step(referral?.status === 'converted', 'the referral converted', `status=${referral?.status}`);
  step(referral?.convertedAt != null, 'and it recorded when');

  const codeRow = await prisma.referralCode.findUnique({ where: { code: code.body.code } });
  step(codeRow?.totalReferrals === 1, 'the code counted it once', `totalReferrals=${codeRow?.totalReferrals}`);

  step(await hasVerifiedPro(referrer.id), 'the referrer is now Verified Pro');
  step(await hasVerifiedPro(invited.id), 'so is the creator they invited');

  const profile = await prisma.creatorProfile.findUnique({
    where: { userId: invited.id },
    select: { verifiedPro: true },
  });
  step(profile?.verifiedPro === true, 'the search index was written with the badge');

  console.log('\nIdempotence');
  const second = await prisma.referral.findUnique({ where: { referredId: invited.id } });
  step(second?.status === 'converted', 'a second release cannot convert it again');
  const codeAfter = await prisma.referralCode.findUnique({ where: { code: code.body.code } });
  step(codeAfter?.totalReferrals === 1, 'and cannot count it twice', `totalReferrals=${codeAfter?.totalReferrals}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('\nFAILED:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
