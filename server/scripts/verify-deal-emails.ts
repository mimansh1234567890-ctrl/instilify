/**
 * Do deal events actually reach someone who is not looking at the app?
 *
 * In-app notifications only work for people who open the app, and nobody opens
 * a marketplace app daily until it has already made them money. A brand did not
 * learn a creator had applied; a creator did not learn they had been paid. Both
 * sides waited on each other and the deal stopped.
 *
 * This walks a real deal and reads Mailpit — a real SMTP server — to confirm
 * the message left. What it cannot prove is deliverability from a production
 * relay: getting past spam filters is a different problem with a different
 * endpoint, and this says so rather than implying otherwise.
 */
import { PrismaClient } from '@prisma/client';

const API = 'http://localhost:3001/api';
const MAILPIT = 'http://localhost:8025';
const prisma = new PrismaClient();

let pass = 0;
let fail = 0;

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    pass++;
    console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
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
    /* none */
  }
  return { status: r.status, body: j };
}

const stamp = Date.now();

/** Mail is sent without blocking the response, so give it a moment. */
async function inboxFor(address: string): Promise<string[]> {
  await new Promise((r) => setTimeout(r, 2000));
  const res = await fetch(`${MAILPIT}/api/v1/messages?limit=200`).then((r) => r.json());
  return (res.messages ?? [])
    .filter((m: any) => (m.To ?? []).some((t: any) => t.Address === address))
    .map((m: any) => m.Subject as string);
}

async function register(role: 'BRAND' | 'CREATOR', tag: string) {
  const email = `mail-${tag}-${stamp}@example.com`;
  const r = await api('/auth/register', {
    method: 'POST',
    body: { email, password: 'Str0ng!Passw0rd#2026', name: `Mail ${tag}`, role },
  });
  const token: string = r.body.accessToken;
  return { email, token, id: JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub };
}

async function main() {
  console.log('\n════ DEAL EMAILS ════\n');

  const brand = await register('BRAND', 'brand');
  const creator = await register('CREATOR', 'creator');
  await api('/users/me', { method: 'PUT', token: brand.token, body: { phone: '9999999999' } });

  const camp = await api('/campaigns', {
    method: 'POST',
    token: brand.token,
    body: {
      title: `Email check ${stamp}`,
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

  // ── applied ──────────────────────────────────────────────────────────
  const app = await api(`/campaigns/${campaignId}/apply`, {
    method: 'POST',
    token: creator.token,
    body: { pitch: 'A pitch long enough to pass validation comfortably.' },
  });
  let brandMail = await inboxFor(brand.email);
  check('brand is emailed when a creator applies', brandMail.includes('New application'), brandMail.join(' | '));

  // ── offer received / accepted ────────────────────────────────────────
  const offer = await api(`/applications/${app.body.id}/offers`, {
    method: 'POST',
    token: brand.token,
    body: { amount: 300_000, message: 'Our number.' },
  });
  let creatorMail = await inboxFor(creator.email);
  check('creator is emailed a new offer', creatorMail.includes('New offer'), creatorMail.join(' | '));

  await api(`/offers/${offer.body.id}/accept`, { method: 'POST', token: creator.token });
  brandMail = await inboxFor(brand.email);
  check('brand is emailed that its offer was accepted', brandMail.includes('Your offer was accepted'), brandMail.join(' | '));

  // ── work submitted / revision / approved ─────────────────────────────
  const ms = await api(`/campaigns/${campaignId}/milestones`, {
    method: 'POST',
    token: brand.token,
    body: { title: 'The reel', amount: 300_000 },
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
      fundingKey: `mail-${stamp}`,
    },
  });

  await api(`/milestones/${milestoneId}/start`, { method: 'POST', token: creator.token });
  await api(`/milestones/${milestoneId}/submit`, {
    method: 'POST',
    token: creator.token,
    body: { deliverableUrl: 'https://cdn.example.com/v1.mp4' },
  });
  brandMail = await inboxFor(brand.email);
  check('brand is emailed when work is submitted', brandMail.includes('Work submitted for review'), brandMail.join(' | '));

  await api(`/milestones/${milestoneId}/request-revision`, {
    method: 'POST',
    token: brand.token,
    body: { notes: 'Trim the opening.' },
  });
  creatorMail = await inboxFor(creator.email);
  check('creator is emailed a revision request', creatorMail.includes('Changes requested'), creatorMail.join(' | '));

  await api(`/milestones/${milestoneId}/submit`, {
    method: 'POST',
    token: creator.token,
    body: { deliverableUrl: 'https://cdn.example.com/v2.mp4' },
  });
  await api(`/milestones/${milestoneId}/approve`, { method: 'POST', token: brand.token });
  creatorMail = await inboxFor(creator.email);
  check('creator is emailed on approval', creatorMail.includes('Your work was approved'), creatorMail.join(' | '));

  // ── paid ─────────────────────────────────────────────────────────────
  await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: { escrowId: escrow.id, creatorUserId: creator.id, amount: 285_000, milestoneId },
  });
  creatorMail = await inboxFor(creator.email);
  check('creator is emailed when they are paid', creatorMail.includes('You have been paid'), creatorMail.join(' | '));

  // ── dispute ──────────────────────────────────────────────────────────
  const escrow2 = await prisma.escrow.create({
    data: {
      campaignId,
      brandId: brand.id,
      creatorId: creator.id,
      amount: 100_000n,
      platformFee: 5_000n,
      creatorAmount: 95_000n,
      status: 'FUNDED',
      fundingKey: `mail2-${stamp}`,
    },
  });
  await api('/disputes', {
    method: 'POST',
    token: creator.token,
    body: { escrowId: escrow2.id, reason: 'The brief changed after I delivered.' },
  });
  brandMail = await inboxFor(brand.email);
  check('the other party is emailed when a dispute is raised', brandMail.includes('A dispute was raised on your deal'), brandMail.join(' | '));

  // ── not spam ─────────────────────────────────────────────────────────
  const dupBefore = (await inboxFor(creator.email)).filter((s) => s === 'You have been paid').length;
  await api('/wallet/escrow/release', {
    method: 'POST',
    token: brand.token,
    body: { escrowId: escrow.id, creatorUserId: creator.id, amount: 285_000, milestoneId },
  }).catch(() => null);
  const dupAfter = (await inboxFor(creator.email)).filter((s) => s === 'You have been paid').length;
  check('a repeated event does not send twice', dupAfter === dupBefore, `${dupBefore} → ${dupAfter}`);

  console.log(`\n════ ${pass} passed, ${fail} failed ════`);
  console.log('NOT PROVEN: deliverability from a production relay — different');
  console.log('endpoint, different problem. This shows the mail is sent and correct.');
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error('\naborted:', e);
  await prisma.$disconnect();
  process.exit(2);
});
