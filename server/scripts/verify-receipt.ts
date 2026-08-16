/**
 * The shareable payment receipt.
 *
 * Deliberately not an invoice wizard: this cannot be composed, only generated
 * from money that actually moved. The signed link is the interesting part —
 * it has to open for an accountant with no login, refuse a tampered
 * signature, and stop working eventually.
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
  const escrow = await seedFundedEscrow(prisma, { campaignId: camp.body.id, brandId: b.id, creatorId: c.id, amount: 300000n, platformFee: 15000n, creatorAmount: 285000n, fundingKey: `rc-${s}` });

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

  const flip = (u: string) => {
    const sig = new URL(u).searchParams.get('signature')!;
    // Deterministic: the last hex digit becomes something it is not.
    const changed = sig.slice(0, -1) + (sig.at(-1) === 'a' ? 'b' : 'a');
    return u.replace(sig, changed);
  };
  const tampered = flip(link.body.url);
  const bad = await fetch(tampered);
  ok('a tampered signature is refused', bad.status === 404, `HTTP ${bad.status}`);
  const expired = link.body.url.replace(/expires=\d+/, 'expires=1000000');
  const old = await fetch(expired);
  ok('an expired link is refused', old.status === 400, `HTTP ${old.status}`);

  // ── the deal one-pager ──
  console.log('\n── deal one-pager ──');
  const ag = await api(`/campaigns/${camp.body.id}/agreement`, { token: c.token });
  ok('either party can get a link', ag.status === 200 && !!ag.body?.url, String(ag.body?.url).slice(0, 56) + '…');
  const agOut = await api(`/campaigns/${camp.body.id}/agreement`, { token: out.token });
  ok('an outsider cannot', agOut.status === 404, `HTTP ${agOut.status}`);

  const agPage = await fetch(ag.body.url);
  const agHtml = await agPage.text();
  ok('the page opens with no login', agPage.status === 200, `HTTP ${agPage.status}`);
  ok('it shows the agreed price', agHtml.includes('3,000'), '₹3,000');
  ok('it lists the milestone', agHtml.includes('The reel'), 'milestone present');
  ok('it names both sides', agHtml.includes('Receipt b') && agHtml.includes('Receipt c'), 'both present');
  // Collapsed first: the sentence wraps in the markup, so a raw regex would
  // fail on the line break rather than on the wording.
  const agText = agHtml.replace(/\s+/g, ' ');
  ok(
    'it does not claim anyone signed anything',
    /not a signed contract/i.test(agText) && /neither party has signed/i.test(agText),
    'states plainly that it is a summary',
  );

  const agTampered = await fetch(flip(ag.body.url));
  ok('a tampered signature is refused', agTampered.status === 404, `HTTP ${agTampered.status}`);

  // A receipt link must not open an agreement: different prefix, different doc.
  const crossed = ag.body.url.replace('/agreements/', '/receipts/');
  const cross = await fetch(crossed);
  ok('a link for one document cannot open the other', cross.status >= 400, `HTTP ${cross.status}`);

  console.log(`\n══ ${pass} passed, ${fail} failed ══`);
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
})();
