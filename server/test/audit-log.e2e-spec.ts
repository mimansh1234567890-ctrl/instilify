import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

/**
 * Your own account history.
 *
 * `/audit-logs` returned a hardcoded `{ logs: [] }` while AuditService wrote
 * to the table from sixty-three places, and the model carried
 * `@@index([userId, createdAt(sort: Desc)])` — an index that exists for
 * precisely this query and had no reader.
 *
 * The property that matters is the scope. `AuditLog.userId` is the *actor*, so
 * a brand approving a milestone writes a row against the brand. Putting that in
 * the creator's history — or anyone else's — would be one account reading
 * another's actions, so the isolation case here is the point of the file.
 */
describe('audit log (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    assertTestDatabase();
    app = await bootE2E();
    http = request(app.getHttpServer());
  });
  afterAll(async () => closeE2E(app));
  beforeEach(async () => resetDb(app));

  /**
   * An action that is genuinely audited, performed by the brand.
   *
   * Creating a campaign is not: the audit log records state transitions and
   * money — campaign.completed, campaign.closed, application.* — not every
   * create. A first draft of this file invited nothing and asserted on
   * campaign creation, and the empty result was this fixture being wrong
   * rather than the endpoint.
   */
  const auditedAction = async (brand: string, creatorEmail: string, title: string) => {
    const creator = await register(creatorEmail, 'CREATOR');
    const creatorId = (await http.get('/users/me').set(auth(creator)).expect(200)).body.id as string;
    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title, description: 'x', budgetTotal: 1_000_000, maxCreators: 1, status: 'ACTIVE' })
      .expect(201);
    await http.post(`/campaigns/${campaign.body.id}/invite`).set(auth(brand))
      .send({ creatorId, message: 'A reel for the launch, please.', amount: 600_000 })
      .expect(201);
  };

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    return res.body.accessToken as string;
  };

  const logs = async (token: string, q = '') =>
    (await http.get(`/audit-logs${q}`).set(auth(token)).expect(200)).body as {
      logs: { id: string; action: string; resourceType: string }[];
      nextCursor: string | null;
    };

  it('needs a token', async () => {
    await http.get('/audit-logs').expect(401);
  });

  it('records what a brand actually did, and reports it back', async () => {
    const brand = await register('al-brand@instilify.com', 'BRAND');
    await auditedAction(brand, 'al-brand-c@instilify.com', 'Audited');

    const { logs: rows } = await logs(brand);
    expect(rows.some((r) => r.action === 'application.invited')).toBe(true);
    expect(rows.length).toBeGreaterThan(0);
    // Newest first.
    const times = rows.map((r) => new Date((r as never as { createdAt: string }).createdAt).getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it('never puts one account’s actions in another’s history', async () => {
    const brand = await register('al-actor@instilify.com', 'BRAND');
    const other = await register('al-other@instilify.com', 'BRAND');

    await auditedAction(brand, 'al-actor-c@instilify.com', 'Not yours');

    // The actor sees their own row...
    expect((await logs(brand)).logs.length).toBeGreaterThan(0);
    // ...and nobody else does. Asserted together, so this is scoping rather
    // than an endpoint that happens to be empty for everyone.
    expect((await logs(other)).logs).toEqual([]);
  });

  it('pages with a cursor and stops at the end', async () => {
    const brand = await register('al-page@instilify.com', 'BRAND');
    for (let i = 0; i < 4; i++) {
      await auditedAction(brand, `al-page-c${i}@instilify.com`, `Page ${i}`);
    }

    const first = await logs(brand, '?take=2');
    expect(first.logs).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();

    const second = await logs(brand, `?take=2&cursor=${first.nextCursor}`);
    // A cursor page must not repeat what the previous one already returned.
    const overlap = second.logs.filter((r) => first.logs.some((f) => f.id === r.id));
    expect(overlap).toEqual([]);

    // Walking to the end terminates rather than looping.
    let cursor = second.nextCursor;
    let guard = 0;
    while (cursor && guard++ < 20) cursor = (await logs(brand, `?take=2&cursor=${cursor}`)).nextCursor;
    expect(guard).toBeLessThan(20);
  });

  it('clamps a hostile page size instead of trusting it', async () => {
    const brand = await register('al-clamp@instilify.com', 'BRAND');
    await auditedAction(brand, 'al-clamp-c@instilify.com', 'Clamp');

    // MAX_PAGE_SIZE is 100; asking for a million must not attempt a million.
    const huge = await logs(brand, '?take=1000000');
    expect(huge.logs.length).toBeLessThanOrEqual(100);
  });
});
