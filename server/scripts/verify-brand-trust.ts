/**
 * The brand's record, as a creator sees it before agreeing to work.
 *
 * The assertions that matter here are refusals. A trust profile that overstates
 * itself is worse than none: a creator who takes a job on the strength of "pays
 * promptly" and then waits three weeks was misled by us, not by the brand.
 *
 * The interval measured is `Milestone.approvedAt → Milestone.paidAt` — the only
 * span a brand controls. Funding-to-release would contain the creator's own
 * working time and would punish brands for slow creators.
 */
const API = 'http://localhost:3001/api';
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
  const r = await api('/auth/register', { method: 'POST', body: { email: `bt-${tag}-${s}@example.com`, password: 'Str0ng!Passw0rd#2026', name: `BT ${tag}`, role } });
  const t = r.body.accessToken;
  return { token: t, id: JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub };
}

(async () => {
  console.log('\n══ BRAND TRUST PROFILE ══\n');
  const viewer = await reg('CREATOR', 'viewer');
  const creator = await reg('CREATOR', 'worker');
  const brand = await reg('BRAND', 'brand');
  await api('/users/me', { method: 'PUT', token: brand.token, body: { phone: '9999999999' } });

  console.log('  A brand with no history');
  let r = await api(`/brands/${brand.id}/trust`, { token: viewer.token });
  ok('is called new, not called safe', r.body?.standing === 'new', r.body?.standing);
  ok('says so plainly', /new to instilify/i.test(r.body?.note ?? ''), r.body?.note);
  ok('publishes no payment behaviour', r.body?.payment?.known === false, r.body?.payment?.reason);
  ok('publishes no cancellation rate', r.body?.cancellationRate?.known === false);
  ok('publishes no dispute rate', r.body?.disputeRate?.known === false);
  ok('publishes no rating', r.body?.reviews?.known === false);
  ok('an empty record never becomes a good one', !JSON.stringify(r.body).includes('"percent":0') || r.body?.disputeRate?.known === false);

  console.log('\n  One real settled payment');
  const camp = await api('/campaigns', { method: 'POST', token: brand.token, body: { title: `Trust ${s}`, description: 'x', budgetTotal: 1000000, maxCreators: 1, status: 'ACTIVE' } });
  const cid = camp.body.id;
  await api(`/campaigns/${cid}/invite`, { method: 'POST', token: brand.token, body: { creatorId: creator.id, message: 'One reel for our launch please.', amount: 300000 } });
  const inbox = await api('/campaigns/applications/mine', { token: creator.token });
  await api(`/offers/${inbox.body[0].offers[0].id}/accept`, { method: 'POST', token: creator.token });

  r = await api(`/brands/${brand.id}/trust`, { token: viewer.token });
  ok('an accepted price is not a settled deal', r.body?.history?.dealsSettled === 0, `${r.body?.history?.dealsSettled}`);
  ok('an unfunded deal is not counted at all', r.body?.history?.dealsFunded === 0, `${r.body?.history?.dealsFunded}`);

  console.log('\n  Privacy');
  const serialised = JSON.stringify({ ...r.body, basis: undefined });
  ok('no deal values', !/\bamount\b|budget|paise/i.test(serialised));
  ok('no briefs', !/\bbrief\b/i.test(serialised));
  ok('no contact details', !/email|phone/i.test(serialised));
  ok('the basis of every figure is published', !!r.body?.basis?.payment, r.body?.basis?.payment);
  ok('and what is withheld is named', Array.isArray(r.body?.basis?.withheld), (r.body?.basis?.withheld ?? []).join(', '));

  console.log('\n  Authorization');
  const anon = await api(`/brands/${brand.id}/trust`);
  ok('a signed-out visitor gets nothing', anon.status === 401, `HTTP ${anon.status}`);
  const notABrand = await api(`/brands/${creator.id}/trust`, { token: viewer.token });
  ok('a creator has no brand profile', notABrand.status === 404, `HTTP ${notABrand.status}`);
  const missing = await api(`/brands/does-not-exist/trust`, { token: viewer.token });
  ok('an unknown id is a 404, not a blank profile', missing.status === 404, `HTTP ${missing.status}`);

  console.log(`\n══ ${pass} passed, ${fail} failed ══`);
  if (fail === 0) {
    console.log('NOT COVERED: a brand past the 5-payment threshold — needs 5 settled');
    console.log('  milestones on one brand, which the dev data does not contain.');
    console.log('  The unit tests cover that path directly.');
  }
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
