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
  const r = await api('/auth/register', { method: 'POST', body: { email: `rtf-${tag}-${s}@example.com`, password: 'Str0ng!Passw0rd#2026', name: `R ${tag}`, role } });
  const t = r.body.accessToken;
  return { token: t, id: JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub };
}
(async () => {
  console.log('\n══ READY TO FUND ══\n');
  const b = await reg('BRAND', 'b'); const c = await reg('CREATOR', 'c');
  const camp = await api('/campaigns', { method: 'POST', token: b.token, body: { title: `RTF ${s}`, description: 'x', brief: 'y', budgetTotal: 1000000, maxCreators: 1, niche: 'TECH', platforms: ['INSTAGRAM'] } });
  await api(`/campaigns/${camp.body.id}`, { method: 'PUT', token: b.token, body: { status: 'ACTIVE' } });
  const q = `?campaignId=${camp.body.id}&creatorUserId=${c.id}`;

  let r = await api(`/wallet/escrow/ready${q}`, { token: b.token });
  ok('not ready before anything', r.body?.ready === false, `${r.body?.reasons?.length} reasons`);
  ok('names the missing phone', (r.body?.reasons ?? []).join(' ').includes('phone'), 'phone');
  ok('names the missing application', (r.body?.reasons ?? []).join(' ').includes('has not applied'), 'application');
  ok('reports every reason at once', (r.body?.reasons ?? []).length >= 2, 'not one at a time');

  await api('/users/me', { method: 'PUT', token: b.token, body: { phone: '9999999999' } });
  const app = await api(`/campaigns/${camp.body.id}/apply`, { method: 'POST', token: c.token, body: { pitch: 'A pitch long enough to pass validation.' } });
  r = await api(`/wallet/escrow/ready${q}`, { token: b.token });
  ok('after applying, needs acceptance', (r.body?.reasons ?? []).join(' ').includes('Accept this creator'), 'acceptance');

  const off = await api(`/applications/${app.body.id}/offers`, { method: 'POST', token: b.token, body: { amount: 300000 } });
  await api(`/offers/${off.body.id}/accept`, { method: 'POST', token: c.token });
  r = await api(`/wallet/escrow/ready${q}`, { token: b.token });
  ok('ready once a price is agreed and no milestones exist', r.body?.ready === true, JSON.stringify(r.body?.reasons));

  const ms = await api(`/campaigns/${camp.body.id}/milestones`, { method: 'POST', token: b.token, body: { title: 'Part one', amount: 200000 } });
  await api(`/milestones/${ms.body.id}/assign`, { method: 'POST', token: b.token, body: { creatorId: c.id } });
  r = await api(`/wallet/escrow/ready${q}`, { token: b.token });
  ok('not ready while milestones fall short of the agreed price', r.body?.ready === false, (r.body?.reasons ?? [])[0]);
  ok('says exactly how much is unassigned', (r.body?.reasons ?? []).join(' ').includes('1000'), '₹1,000 left');

  const fundNow = await api('/wallet/escrow/fund', { method: 'POST', token: b.token, body: { campaignId: camp.body.id, creatorUserId: c.id, amount: 300000 } });
  ok('and funding refuses with the same reason', fundNow.status === 400 && String(fundNow.body?.message).includes('assign the remaining'), 'guard matches the endpoint');

  const ms2 = await api(`/campaigns/${camp.body.id}/milestones`, { method: 'POST', token: b.token, body: { title: 'Part two', amount: 100000 } });
  await api(`/milestones/${ms2.body.id}/assign`, { method: 'POST', token: b.token, body: { creatorId: c.id } });
  r = await api(`/wallet/escrow/ready${q}`, { token: b.token });
  ok('ready once milestones add up exactly', r.body?.ready === true, `${r.body?.milestoneTotal} = ${r.body?.agreedAmount}`);

  const fund = await api('/wallet/escrow/fund', { method: 'POST', token: b.token, body: { campaignId: camp.body.id, creatorUserId: c.id, amount: 300000 } });
  ok('and funding gets past every guard', fund.status !== 400, `HTTP ${fund.status}${fund.status === 503 ? ' (Cashfree unconfigured)' : ''}`);

  console.log(`\n══ ${pass} passed, ${fail} failed ══`);
  process.exit(fail === 0 ? 0 : 1);
})();
