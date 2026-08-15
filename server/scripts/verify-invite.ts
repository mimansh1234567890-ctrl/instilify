/**
 * Brand → creator proposal.
 *
 * The interesting assertions are the refusals. An invitation creates an
 * application on someone else's behalf and puts money on the table, so the
 * question is who may do it, to whom, and how often.
 */
const API = 'http://localhost:3001/api';
const s = Date.now();
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = '') => { c ? pass++ : fail++; console.log(`  ${c ? '✓' : '✗'} ${n}${d ? ` — ${d}` : ''}`); };
async function api(p: string, o: any = {}) {
  const r = await fetch(`${API}${p}`, { method: o.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(o.token && { Authorization: `Bearer ${o.token}` }) },
    ...(o.body !== undefined && { body: JSON.stringify(o.body) }) });
  let j: any = null; try { j = await r.json(); } catch {}
  return { status: r.status, body: j };
}
async function reg(role: string, tag: string) {
  const r = await api('/auth/register', { method: 'POST', body: { email: `inv-${tag}-${s}@example.com`, password: 'Str0ng!Passw0rd#2026', name: `Inv ${tag}`, role } });
  const t = r.body.accessToken;
  return { token: t, id: JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub };
}
const MSG = 'We would love you to make one reel for our launch.';

(async () => {
  console.log('\n══ BRAND → CREATOR PROPOSAL ══\n');
  const brand = await reg('BRAND', 'brand');
  const other = await reg('BRAND', 'other');
  const creator = await reg('CREATOR', 'creator');
  const creator2 = await reg('CREATOR', 'creator2');
  await api('/users/me', { method: 'PUT', token: brand.token, body: { phone: '9999999999' } });

  const camp = await api('/campaigns', { method: 'POST', token: brand.token, body: { title: `Invite ${s}`, description: 'x', brief: 'y', budgetTotal: 1000000, maxCreators: 1, niche: 'TECH', platforms: ['INSTAGRAM'] } });
  const id = camp.body.id;

  // Campaign must be open.
  let r = await api(`/campaigns/${id}/invite`, { method: 'POST', token: brand.token, body: { creatorId: creator.id, message: MSG, amount: 300000 } });
  ok('refuses while the campaign is a draft', r.status === 400, r.body?.message);

  await api(`/campaigns/${id}`, { method: 'PUT', token: brand.token, body: { status: 'ACTIVE' } });

  // Authorization.
  r = await api(`/campaigns/${id}/invite`, { method: 'POST', token: other.token, body: { creatorId: creator.id, message: MSG, amount: 300000 } });
  ok('another brand cannot invite on this campaign', r.status === 403, `HTTP ${r.status}`);
  r = await api(`/campaigns/${id}/invite`, { method: 'POST', token: creator.token, body: { creatorId: creator2.id, message: MSG, amount: 300000 } });
  ok('a creator cannot invite at all', r.status === 403, `HTTP ${r.status}`);

  // Target validation.
  r = await api(`/campaigns/${id}/invite`, { method: 'POST', token: brand.token, body: { creatorId: other.id, message: MSG, amount: 300000 } });
  ok('cannot invite an account that is not a creator', r.status === 400, r.body?.message);
  r = await api(`/campaigns/${id}/invite`, { method: 'POST', token: brand.token, body: { creatorId: 'nobody', message: MSG, amount: 300000 } });
  ok('cannot invite someone who does not exist', r.status === 404, `HTTP ${r.status}`);

  // Input validation.
  r = await api(`/campaigns/${id}/invite`, { method: 'POST', token: brand.token, body: { creatorId: creator.id, message: MSG, amount: 0 } });
  ok('refuses a zero offer', r.status === 400, `HTTP ${r.status}`);
  r = await api(`/campaigns/${id}/invite`, { method: 'POST', token: brand.token, body: { creatorId: creator.id, message: 'hi', amount: 300000 } });
  ok('refuses a bare number with no message', r.status === 400, `HTTP ${r.status}`);

  // The happy path.
  const invited = await api(`/campaigns/${id}/invite`, { method: 'POST', token: brand.token, body: { creatorId: creator.id, message: MSG, amount: 300000 } });
  ok('the brand can invite', invited.status === 201, `HTTP ${invited.status}`);
  ok('it records who started it', !!invited.body?.invitedById, 'invitedById set');
  ok('and it opens as a negotiation', invited.body?.status === 'NEGOTIATING', invited.body?.status);

  // Duplicate.
  r = await api(`/campaigns/${id}/invite`, { method: 'POST', token: brand.token, body: { creatorId: creator.id, message: MSG, amount: 400000 } });
  ok('a second invitation is refused', r.status === 409, r.body?.message);

  // The creator's side.
  const mine = await api('/campaigns/applications/mine', { token: creator.token });
  ok('the creator sees it in their own list', Array.isArray(mine.body) && mine.body.length === 1, `${mine.body?.length}`);
  ok('with the campaign attached', !!mine.body?.[0]?.campaign?.title, mine.body?.[0]?.campaign?.title);
  ok('and the live offer', !!mine.body?.[0]?.offers?.[0]?.amount, String(mine.body?.[0]?.offers?.[0]?.amount));
  ok('and who invited them', !!mine.body?.[0]?.invitedBy?.name, mine.body?.[0]?.invitedBy?.name);

  const notMine = await api('/campaigns/applications/mine', { token: creator2.token });
  ok('an unrelated creator sees none of it', Array.isArray(notMine.body) && notMine.body.length === 0, `${notMine.body?.length}`);
  const asBrand = await api('/campaigns/applications/mine', { token: brand.token });
  ok('a brand cannot use the creator inbox', asBrand.status === 403, `HTTP ${asBrand.status}`);

  // Accepting flows into the existing lifecycle.
  const offerId = mine.body[0].offers[0].id;
  const wrongCreator = await api(`/offers/${offerId}/accept`, { method: 'POST', token: creator2.token });
  ok('another creator cannot accept it', wrongCreator.status === 404, `HTTP ${wrongCreator.status}`);
  const selfAccept = await api(`/offers/${offerId}/accept`, { method: 'POST', token: brand.token });
  ok('the brand cannot accept its own offer', selfAccept.status === 400, `HTTP ${selfAccept.status}`);

  const accepted = await api(`/offers/${offerId}/accept`, { method: 'POST', token: creator.token });
  ok('the creator can accept', accepted.status === 201, `HTTP ${accepted.status}`);
  const after = await api('/campaigns/applications/mine', { token: creator.token });
  ok('which accepts them onto the campaign', after.body?.[0]?.status === 'ACCEPTED', after.body?.[0]?.status);
  ok('and agrees the price', String(after.body?.[0]?.agreedAmount) === '300000', String(after.body?.[0]?.agreedAmount));

  const twice = await api(`/offers/${offerId}/accept`, { method: 'POST', token: creator.token });
  ok('accepting twice is refused', twice.status === 400, `HTTP ${twice.status}`);

  // The existing deal lifecycle continues.
  const ready = await api(`/wallet/escrow/ready?campaignId=${id}&creatorUserId=${creator.id}`, { token: brand.token });
  ok('the deal is now fundable through the normal path', ready.body?.ready === true, JSON.stringify(ready.body?.reasons));

  // Slots.
  const full = await api(`/campaigns/${id}/invite`, { method: 'POST', token: brand.token, body: { creatorId: creator2.id, message: MSG, amount: 300000 } });
  ok('no invitation once the campaign is full', full.status === 400, full.body?.message);

  console.log(`\n══ ${pass} passed, ${fail} failed ══`);
  process.exit(fail === 0 ? 0 : 1);
})();
