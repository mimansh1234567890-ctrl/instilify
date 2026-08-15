/**
 * The funding path, against the running server.
 *
 * The question this answers is narrower than "does payment work" and more
 * useful: **can anything on this server fund an escrow without a real payment?**
 *
 * That matters because every other safeguard in the product is downstream of
 * it. A FUNDED escrow tells a creator to start work, lets a milestone be
 * released, and counts towards campaign completion. If any route, retry or
 * unauthenticated request can reach that state without money arriving, the
 * escrow means nothing.
 *
 * With no Cashfree credentials configured — the state this environment is in —
 * the whole provider leg is BLOCKED and printed as such. What can still be
 * proven live is that the server fails *closed*: it refuses, and it never
 * quietly marks anything funded on the way.
 *
 * The script never reports a payment it did not observe. Where credentials
 * exist, more of it runs; where they do not, the missing half is named.
 */
const API = 'http://localhost:3001/api';
const s = Date.now();
let pass = 0,
  fail = 0;
const blocked: string[] = [];
const ok = (n: string, c: boolean, d = '') => {
  c ? pass++ : fail++;
  console.log(`  ${c ? '✓' : '✗'} ${n}${d ? ` — ${d}` : ''}`);
};

async function api(p: string, o: any = {}) {
  const r = await fetch(`${API}${p}`, {
    method: o.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(o.token && { Authorization: `Bearer ${o.token}` }),
      ...o.headers,
    },
    ...(o.body !== undefined && { body: typeof o.body === 'string' ? o.body : JSON.stringify(o.body) }),
  });
  let j: any = null;
  try {
    j = await r.json();
  } catch {}
  return { status: r.status, body: j };
}

async function reg(role: string, tag: string) {
  const r = await api('/auth/register', {
    method: 'POST',
    body: {
      email: `pay-${tag}-${s}@example.com`,
      password: 'Str0ng!Passw0rd#2026',
      name: `Pay ${tag}`,
      role,
    },
  });
  const t = r.body.accessToken;
  return { token: t, id: JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub };
}

const AGREED = 300_000;

(async () => {
  console.log('\n══ PAYMENT / FUNDING LIFECYCLE ══\n');

  // ── Is the provider configured on this server? ─────────────────────
  // Asked by probing, not by reading our own env: the server is what has the
  // credentials, and it is the server's behaviour being verified.
  const probe = await api('/webhooks/cashfree', {
    method: 'POST',
    headers: { 'x-webhook-signature': 'probe', 'x-webhook-timestamp': '1' },
    body: '{}',
  });
  const configured = probe.status !== 503;
  console.log(`  provider configured on server: ${configured ? 'yes' : 'no'}\n`);

  // ── The webhook endpoint, which is unauthenticated by necessity ─────
  console.log('  Webhook endpoint');
  const noSig = await api('/webhooks/cashfree', { method: 'POST', body: '{}' });
  ok('refuses a request with no signature', noSig.status === 400, `HTTP ${noSig.status}`);

  if (!configured) {
    ok(
      'refuses to process anything while unconfigured, rather than defaulting open',
      probe.status === 503,
      `HTTP ${probe.status}`,
    );
    blocked.push('Signed-webhook funding — no CASHFREE_CLIENT_SECRET on the server');
  } else {
    const bad = await api('/webhooks/cashfree', {
      method: 'POST',
      headers: { 'x-webhook-signature': 'not-a-signature', 'x-webhook-timestamp': String(Date.now()) },
      body: JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK' }),
    });
    ok('refuses an invalid signature', bad.status === 400, `HTTP ${bad.status}`);
  }

  // ── A real deal, up to the point money is asked for ─────────────────
  console.log('\n  Deal up to funding');
  const brand = await reg('BRAND', 'brand');
  const other = await reg('BRAND', 'other');
  const creator = await reg('CREATOR', 'creator');
  await api('/users/me', { method: 'PUT', token: brand.token, body: { phone: '9999999999' } });

  const camp = await api('/campaigns', {
    method: 'POST',
    token: brand.token,
    body: {
      title: `Pay ${s}`,
      description: 'x',
      brief: 'y',
      budgetTotal: 1_000_000,
      maxCreators: 1,
      niche: 'TECH',
      platforms: ['INSTAGRAM'],
    },
  });
  const campaignId = camp.body.id;
  await api(`/campaigns/${campaignId}`, { method: 'PUT', token: brand.token, body: { status: 'ACTIVE' } });

  // Not ready yet: nobody has agreed a price.
  let ready = await api(
    `/wallet/escrow/ready?campaignId=${campaignId}&creatorUserId=${creator.id}`,
    { token: brand.token },
  );
  ok('not fundable before anyone has agreed', ready.body?.ready === false, ready.body?.reasons?.[0]);

  await api(`/campaigns/${campaignId}/invite`, {
    method: 'POST',
    token: brand.token,
    body: { creatorId: creator.id, message: 'One reel for our launch, please.', amount: AGREED },
  });
  const mine = await api('/campaigns/applications/mine', { token: creator.token });
  await api(`/offers/${mine.body[0].offers[0].id}/accept`, { method: 'POST', token: creator.token });

  ready = await api(`/wallet/escrow/ready?campaignId=${campaignId}&creatorUserId=${creator.id}`, {
    token: brand.token,
  });
  ok('fundable once the price is agreed', ready.body?.ready === true, JSON.stringify(ready.body?.reasons));
  ok('and reports the agreed price', String(ready.body?.agreedAmount) === String(AGREED), String(ready.body?.agreedAmount));

  // ── Who may start a payment ─────────────────────────────────────────
  console.log('\n  Authorization on funding');
  let r = await api('/wallet/escrow/fund', {
    method: 'POST',
    token: creator.token,
    body: { campaignId, creatorUserId: creator.id, amount: AGREED },
  });
  ok('a creator cannot fund', r.status === 403, `HTTP ${r.status}`);

  r = await api('/wallet/escrow/fund', {
    method: 'POST',
    token: other.token,
    body: { campaignId, creatorUserId: creator.id, amount: AGREED },
  });
  ok("another brand cannot fund this campaign", r.status === 403, `HTTP ${r.status}`);

  r = await api('/wallet/escrow/fund', {
    method: 'POST',
    token: brand.token,
    body: { campaignId, creatorUserId: creator.id, amount: 100 },
  });
  ok('the client cannot choose its own amount', r.status === 400, r.body?.message);

  r = await api('/wallet/escrow/fund', {
    method: 'POST',
    token: brand.token,
    body: { campaignId, creatorUserId: other.id, amount: AGREED },
  });
  ok('cannot name a payee who is not on the deal', r.status === 400, r.body?.message);

  // ── The claim that matters ──────────────────────────────────────────
  console.log('\n  Nothing reaches FUNDED without a payment');
  const funded = await api('/wallet/escrow/fund', {
    method: 'POST',
    token: brand.token,
    body: { campaignId, creatorUserId: creator.id, amount: AGREED },
  });

  if (funded.status === 201) {
    const escrowId = funded.body?.escrow?.id;
    ok('an escrow is opened, not funded', funded.body?.escrow?.status === 'PENDING_PAYMENT', funded.body?.escrow?.status);
    const st = await api(`/wallet/escrow/${escrowId}/status`, { token: brand.token });
    ok('and the server says so when asked', st.body?.funded === false, `funded=${st.body?.funded}`);

    // The creator must not have been told the money is secured.
    const notes = await api('/notifications?limit=50', { token: creator.token });
    const list: any[] = notes.body?.notifications ?? notes.body ?? [];
    ok(
      'the creator is not told their payment is secured',
      !list.some((n) => String(n.title).toLowerCase().includes('secured')),
      `${list.length} notifications`,
    );

    // Retrying returns the same escrow rather than opening a second one.
    const retry = await api('/wallet/escrow/fund', {
      method: 'POST',
      token: brand.token,
      body: { campaignId, creatorUserId: creator.id, amount: AGREED },
    });
    ok('a retry returns the same escrow', retry.body?.escrow?.id === escrowId, retry.body?.escrow?.id);

    blocked.push('Escrow reaching FUNDED — needs a provider webhook, which needs credentials');
  } else {
    // No credentials: `createIntent` cannot be called, so funding fails. The
    // point is *how* it fails.
    ok(
      'funding fails outright rather than pretending',
      funded.status >= 400,
      `HTTP ${funded.status}`,
    );
    const escrows = await api('/wallet/escrows', { token: brand.token });
    const rows: any[] = escrows.body?.escrows ?? escrows.body ?? [];
    ok(
      'no escrow was left claiming to be funded',
      rows.every((e: any) => e.status !== 'FUNDED'),
      rows.map((e: any) => e.status).join(',') || 'none',
    );
    const notes = await api('/notifications?limit=50', { token: creator.token });
    const list: any[] = notes.body?.notifications ?? notes.body ?? [];
    ok(
      'and the creator was told nothing about money being held',
      !list.some((n) => String(n.title).toLowerCase().includes('secured')),
      `${list.length} notifications`,
    );
    blocked.push('Order creation, checkout and webhook funding — no Cashfree credentials');
  }

  console.log(`\n══ ${pass} passed, ${fail} failed ══`);
  if (blocked.length) {
    console.log('BLOCKED (not passed, not tested):');
    for (const b of blocked) console.log(`  - ${b}`);
    console.log(
      '  The full lifecycle IS covered by test/payment-lifecycle.e2e-spec.ts, which\n' +
        '  signs real Cashfree-shaped webhooks and runs the real verification. That\n' +
        '  proves our side of the boundary, not Cashfree\'s.',
    );
  }
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
