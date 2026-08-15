/**
 * The shareable payment receipt.
 *
 * Deliberately not an invoice wizard: this cannot be composed, only generated
 * from money that actually moved. The signed link is the interesting part —
 * it has to open for an accountant with no login, refuse a tampered
 * signature, and stop working eventually.
 */
import { PrismaClient } from '@prisma/client';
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
  const r = await api('/auth/register', { method: 'POST', body: { email: `rc-${tag}-${s}@example.com`, password: 'Str0ng!Passw0rd#2026', name: `Receipt ${tag}`, role } });
  const t = r.body.accessToken;
  return { token: t, id: JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub };
}
(async () => {
  console.log('\n══ SHAREABLE RECEIPT ══\n');
  const b = await reg('BRAND', 'b'); const c = await reg('CREATOR', 'c'); const out = await reg('CREATOR', 'out');
  await api('/users/me', { method: 'PUT', token: b.token, body: { phone: '9999999999' } });
  const camp = await api('/campaigns', { method: 'POST', token: b.token, body: { title: `Receipt ${s}`, description: 'x', brief: 'y', budgetTotal: 500000, maxCreators: 2, niche: 'TECH', platforms: ['INSTAGRAM'] } });
  await api(`/campaigns/${camp.body.id}`, { method: 'PUT', token: b.token, body: { status: 'ACTIVE' } });
  const app = await api(`/campaigns/${camp.body.id}/apply`, { method: 'POST', token: c.token, body: { pitch: 'A pitch long enough to pass validation.' } });
  const off = await api(`/applications/${app.body.id}/offers`, { method: 'POST', token: b.token, body: { amount: 300000 } });
  await api(`/offers/${off.body.id}/accept`, { method: 'POST', token: c.token });
  const ms = await api(`/campaigns/${camp.body.id}/milestones`, { method: 'POST', token: b.token, body: { title: 'The reel', amount: 300000 } });
  await api(`/milestones/${ms.body.id}/assign`, { method: 'POST', token: b.token, body: { creatorId: c.id } });
  const escrow = await prisma.escrow.create({ data: { campaignId: camp.body.id, brandId: b.id, creatorId: c.id, amount: 300000n, platformFee: 15000n, creatorAmount: 285000n, status: 'FUNDED', fundingKey: `rc-${s}` } });

  const early = await api(`/wallet/escrow/${escrow.id}/receipt`, { token: b.token });
  ok('no receipt before anything is released', early.status === 400, early.body?.message);

  await api(`/milestones/${ms.body.id}/start`, { method: 'POST', token: c.token });
  await api(`/milestones/${ms.body.id}/submit`, { method: 'POST', token: c.token, body: { deliverableUrl: 'https://cdn.example.com/v.mp4' } });
  await api(`/milestones/${ms.body.id}/approve`, { method: 'POST', token: b.token });
  await api('/wallet/escrow/release', { method: 'POST', token: b.token, body: { escrowId: escrow.id, creatorUserId: c.id, amount: 285000, milestoneId: ms.body.id } });

  const link = await api(`/wallet/escrow/${escrow.id}/receipt`, { token: b.token });
  ok('brand gets a link after release', link.status === 200 && !!link.body?.url, String(link.body?.url).slice(0, 58) + '…');
  const creatorLink = await api(`/wallet/escrow/${escrow.id}/receipt`, { token: c.token });
  ok('creator gets one too', creatorLink.status === 200, `HTTP ${creatorLink.status}`);
  const outsider = await api(`/wallet/escrow/${escrow.id}/receipt`, { token: out.token });
  ok('an outsider does not', outsider.status === 404, `HTTP ${outsider.status}`);

  // The page itself, fetched with no session — the whole point.
  const page = await fetch(link.body.url);
  const html = await page.text();
  ok('the page opens with no login', page.status === 200, `HTTP ${page.status}`);
  ok('it names who paid whom', html.includes('Receipt b') && html.includes('Receipt c'), 'both parties present');
  ok('it shows the agreed amount', html.includes('3,000'), '₹3,000');
  ok('it shows the platform fee', html.includes('150'), 'fee line present');
  ok('it does not claim to be a tax invoice', !/tax invoice(?!,)/i.test(html.replace('not a tax invoice','')), 'no tax-invoice wording');

  const tampered = link.body.url.replace(/signature=\w/, 'signature=0');
  const bad = await fetch(tampered);
  ok('a tampered signature is refused', bad.status === 404, `HTTP ${bad.status}`);
  const expired = link.body.url.replace(/expires=\d+/, 'expires=1000000');
  const old = await fetch(expired);
  ok('an expired link is refused', old.status === 400, `HTTP ${old.status}`);

  console.log(`\n══ ${pass} passed, ${fail} failed ══`);
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
})();
