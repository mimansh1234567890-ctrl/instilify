/**
 * The public creator card.
 *
 * The interesting assertions are the negative ones. The card is forwardable to
 * anyone, so what must never appear on it decides the design: a brand's name,
 * a campaign title, anyone's earnings, or a deliverable the creator did not
 * explicitly choose to publish.
 */
import { PrismaClient } from '@prisma/client';
import { seedFundedEscrow } from './seed-escrow';

const API = 'http://localhost:3001/api';
const prisma = new PrismaClient();
const s = Date.now();
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = '') => { c ? pass++ : fail++; console.log(`  ${c ? '✓' : '✗'} ${n}${d ? ` — ${d}` : ''}`); };

async function api(p: string, o: any = {}) {
  const r = await fetch(`${API}${p}`, {
    method: o.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(o.token && { Authorization: `Bearer ${o.token}` }) },
    ...(o.body !== undefined && { body: JSON.stringify(o.body) }),
  });
  let j: any = null; try { j = await r.json(); } catch {}
  return { status: r.status, body: j };
}
async function reg(role: string, tag: string) {
  const r = await api('/auth/register', { method: 'POST', body: { email: `cc-${tag}-${s}@example.com`, password: 'Str0ng!Passw0rd#2026', name: `Card ${tag}`, role } });
  const t = r.body.accessToken;
  return { token: t, id: JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub };
}

(async () => {
  console.log('\n══ PUBLIC CREATOR CARD ══\n');
  const b = await reg('BRAND', 'brand');
  const c = await reg('CREATOR', 'creator');
  const out = await reg('CREATOR', 'out');
  await api('/users/me', { method: 'PUT', token: b.token, body: { phone: '9999999999' } });
  const handle = `cardcreator${s}`.slice(0, 24);
  await api('/users/me', { method: 'PUT', token: c.token, body: { handle, bio: 'I make tech reels.' } });
  await api('/users/me/creator-profile', { method: 'PUT', token: c.token, body: { niche: 'Tech', category: 'Reels', platforms: ['INSTAGRAM'] } });

  // Before any deal, the card must exist and claim nothing.
  const early = await fetch(`${API}/c/${handle}`);
  const earlyHtml = await early.text();
  ok('card exists before any deal', early.status === 200, `HTTP ${early.status}`);
  ok('and claims nothing verified yet', /nothing verified to show/i.test(earlyHtml), 'says so plainly');

  // Run a full deal.
  const SECRET_CAMPAIGN = `SecretCampaign${s}`;
  const camp = await api('/campaigns', { method: 'POST', token: b.token, body: { title: SECRET_CAMPAIGN, description: 'x', brief: 'y', budgetTotal: 500000, maxCreators: 2, niche: 'TECH', platforms: ['INSTAGRAM'] } });
  await api(`/campaigns/${camp.body.id}`, { method: 'PUT', token: b.token, body: { status: 'ACTIVE' } });
  const app = await api(`/campaigns/${camp.body.id}/apply`, { method: 'POST', token: c.token, body: { pitch: 'A pitch long enough to pass validation.' } });
  const off = await api(`/applications/${app.body.id}/offers`, { method: 'POST', token: b.token, body: { amount: 300000 } });
  await api(`/offers/${off.body.id}/accept`, { method: 'POST', token: c.token });
  const ms = await api(`/campaigns/${camp.body.id}/milestones`, { method: 'POST', token: b.token, body: { title: 'The reel', amount: 300000 } });
  await api(`/milestones/${ms.body.id}/assign`, { method: 'POST', token: b.token, body: { creatorId: c.id } });
  const escrow = await seedFundedEscrow(prisma, { campaignId: camp.body.id, brandId: b.id, creatorId: c.id, amount: 300000n, platformFee: 15000n, creatorAmount: 285000n, fundingKey: `cc-${s}` });
  await api(`/milestones/${ms.body.id}/start`, { method: 'POST', token: c.token });
  const SECRET_URL = `https://cdn.example.com/private-asset-${s}.mp4`;
  await api(`/milestones/${ms.body.id}/submit`, { method: 'POST', token: c.token, body: { deliverableUrl: SECRET_URL } });
  await api(`/milestones/${ms.body.id}/approve`, { method: 'POST', token: b.token });
  await api('/wallet/escrow/release', { method: 'POST', token: b.token, body: { escrowId: escrow.id, creatorUserId: c.id, amount: 285000, milestoneId: ms.body.id } });
  await api(`/campaigns/${camp.body.id}`, { method: 'PUT', token: b.token, body: { status: 'COMPLETED' } });
  await api(`/campaigns/${camp.body.id}/reviews`, { method: 'POST', token: b.token, body: { rating: 5, comment: 'Delivered early.' } });

  const after = await fetch(`${API}/c/${handle}`);
  const html = await after.text();
  ok('card shows the completed campaign count', /Campaigns completed/.test(html) && html.includes('>1<'), 'verified section present');
  ok('card shows a score built from settled deals', /not from follower count/i.test(html), 'stated on the page');
  ok('card shows the review text', html.includes('Delivered early.'), 'review present');

  // ── the negative assertions ──
  ok('does NOT leak the brand name', !html.includes('Card brand'), 'brand absent');
  ok('does NOT leak the campaign title', !html.includes(SECRET_CAMPAIGN), 'campaign absent');
  ok('does NOT leak the deliverable url by default', !html.includes(SECRET_URL), 'asset absent');
  ok('does NOT leak earnings', !html.includes('2,850') && !html.includes('285000'), 'no payout figures');
  ok('does NOT leak the email', !html.includes(`cc-creator-${s}@example.com`), 'no contact details');

  // ── opt-in ──
  const versions = await api(`/milestones/${ms.body.id}/deliverables`, { token: c.token });
  const vId = versions.body[0].id;
  const byOther = await api(`/deliverables/${vId}/featured`, { method: 'POST', token: out.token, body: { featured: true } });
  ok('another creator cannot feature someone else’s work', byOther.status >= 400, `HTTP ${byOther.status}`);
  const byBrand = await api(`/deliverables/${vId}/featured`, { method: 'POST', token: b.token, body: { featured: true } });
  ok('the paying brand cannot publish it either', byBrand.status >= 400, `HTTP ${byBrand.status}`);

  const feature = await api(`/deliverables/${vId}/featured`, { method: 'POST', token: c.token, body: { featured: true } });
  ok('the creator can feature their own work', feature.status === 201, `HTTP ${feature.status}`);

  const featured = await fetch(`${API}/c/${handle}`).then((r) => r.text());
  ok('and then it appears', featured.includes(SECRET_URL), 'asset now shown by choice');

  await api(`/deliverables/${vId}/featured`, { method: 'POST', token: c.token, body: { featured: false } });
  const hidden = await fetch(`${API}/c/${handle}`).then((r) => r.text());
  ok('and can be taken down again', !hidden.includes(SECRET_URL), 'asset removed');

  // ── self-declared reach (#7) ──
  console.log('\n── reach, stated by the creator ──');
  await api('/users/me/creator-profile', {
    method: 'PUT',
    token: c.token,
    body: { totalFollowers: 52000, instagramHandle: 'cardcreator', followerProofUrl: 'https://cdn.example.com/proof.png' },
  });
  const reach = await fetch(`${API}/c/${handle}`).then((r) => r.text());
  ok('reach appears on the card', reach.includes('52,000'), 'follower figure shown');
  ok('labelled as not verified', /not verified/i.test(reach), 'stated plainly');
  ok('says Instilify does not connect to Instagram', /does not connect to Instagram/i.test(reach), 'no implied verification');
  ok('links the proof screenshot', reach.includes('proof.png'), 'brand can judge it');
  ok('shows when the claim was last updated', /Last updated/.test(reach), 'staleness visible');

  // ── brief templates (#8) ──
  console.log('\n── brief templates ──');
  const tpl = await api('/campaigns/brief-templates', { token: b.token });
  ok('five templates are offered', Array.isArray(tpl.body) && tpl.body.length === 5, `${tpl.body?.length} templates`);
  const ugc = (tpl.body ?? []).find((t: any) => t.id === 'ugc-ad');
  ok('each carries a usable brief', !!ugc?.brief && ugc.brief.length > 200, `${ugc?.brief?.length} chars`);
  ok('and suggested milestones', Array.isArray(ugc?.milestones) && ugc.milestones.length > 0, `${ugc?.milestones?.length}`);
  ok(
    'the brief tells the creator what NOT to do',
    /PLEASE DO NOT/.test(ugc?.brief ?? ''),
    'the section that prevents revision rounds',
  );
  ok('usage rights are called out', !!ugc?.usageRightsHint, ugc?.usageRightsHint?.slice(0, 40) + '…');

  const missing = await fetch(`${API}/c/nobody-${s}`);
  ok('an unknown handle is a 404', missing.status === 404, `HTTP ${missing.status}`);

  console.log(`\n══ ${pass} passed, ${fail} failed ══`);
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
})();
