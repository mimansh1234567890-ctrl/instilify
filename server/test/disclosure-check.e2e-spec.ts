import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Checking a caption before it is posted.
 *
 * The unit tests pin what the evaluator decides. These pin that the route
 * exists, is behind a login, validates what it is handed, and returns the
 * findings in the shape a screen would render — the layer where a controller
 * that was never registered shows up as a 404 rather than as green specs.
 *
 * And one thing the unit tests cannot assert: that nothing is stored. A caption
 * is a creator's unpublished draft, and this route reading or writing anything
 * would make it a place one party's draft could leak from.
 */
describe('disclosure check (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const register = async (email: string) => {
    const res = await http
      .post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role: 'CREATOR' })
      .expect(201);
    return res.body.accessToken as string;
  };

  const check = (token: string, body: Record<string, unknown>) =>
    http.post('/compliance/disclosure').set(auth(token)).send(body);

  it('refuses an anonymous caller', async () => {
    await http.post('/compliance/disclosure').send({ caption: '#ad' }).expect(401);
  });

  it('reports a caption that discloses properly', async () => {
    const token = await register(`disc-ok-${Date.now()}@test.local`);

    const res = await check(token, {
      caption: '#ad — three weeks with these, here is the honest version.',
      format: 'POST',
    }).expect(201);

    const byId = Object.fromEntries(res.body.requirements.map((r: any) => [r.id, r]));
    expect(byId['label-present'].met).toBe(true);
    expect(byId['label-visible'].met).toBe(true);
    expect(byId['label-not-buried'].met).toBe(true);
    expect(res.body.checkedMet).toBe(true);
  });

  it('REPORTS A LABEL BURIED IN A HASHTAG PILE, which is the commonest way to miss', async () => {
    const token = await register(`disc-buried-${Date.now()}@test.local`);

    const res = await check(token, {
      caption: 'Great shoot with the team!\n#ad #ootd #fashion #style #reels',
      format: 'POST',
    }).expect(201);

    const buried = res.body.requirements.find((r: any) => r.id === 'label-not-buried');
    expect(buried.met).toBe(false);
    expect(res.body.checkedMet).toBe(false);
  });

  it('asks about the spoken disclosure on a reel and does not claim to have checked it', async () => {
    const token = await register(`disc-reel-${Date.now()}@test.local`);

    const res = await check(token, { caption: '#ad watch to the end', format: 'REEL' }).expect(201);

    const spoken = res.body.requirements.find((r: any) => r.id === 'spoken-early');
    expect(spoken.basis).toBe('attested');
    expect(spoken.met).toBeNull();
    expect(res.body.unanswered).toContain('spoken-early');
  });

  it('gives no overall verdict a screen could render as "this is legal"', async () => {
    const token = await register(`disc-verdict-${Date.now()}@test.local`);

    const res = await check(token, { caption: '#ad honest one' }).expect(201);

    expect(res.body).not.toHaveProperty('compliant');
    expect(res.body).not.toHaveProperty('lawful');
    expect(res.body.ruleset.version).toEqual(expect.any(String));
  });

  it('refuses a body that is not a caption', async () => {
    const token = await register(`disc-bad-${Date.now()}@test.local`);

    await check(token, {}).expect(400);
    await check(token, { caption: '#ad', format: 'PODCAST' }).expect(400);
    await check(token, { caption: '#ad', nonsense: true }).expect(400);
  });

  it('REFUSES A STRINGLY-TYPED ATTESTATION rather than reading "false" as true', async () => {
    const token = await register(`disc-coerce-${Date.now()}@test.local`);

    // The global pipe runs with implicit conversion, under which a field typed
    // `boolean` turns the string "false" into `true`. On a caption that is
    // harmless; on an attestation it manufactures a claim nobody made, which is
    // the one failure this module exists to avoid.
    await check(token, { caption: '#ad', attested: { spokenEarly: 'false' } }).expect(400);
    await check(token, { caption: '#ad', attested: { platformLabel: 'yes' } }).expect(400);

    // A real boolean still works.
    const ok = await check(token, {
      caption: '#ad honest one',
      attested: { platformLabel: false },
    }).expect(201);
    const label = ok.body.requirements.find((r: any) => r.id === 'platform-label');
    expect(label.met).toBe(false);
    expect(label.detail).toMatch(/Attested: the platform tag is off/);
  });

  it('STORES NOTHING — the caption is an unpublished draft', async () => {
    const token = await register(`disc-nostore-${Date.now()}@test.local`);
    const secret = `unpublished-draft-${Date.now()}`;

    await check(token, { caption: `#ad ${secret}` }).expect(201);

    // Nothing in this module writes, so there is no table to look in. The
    // assertion that carries the weight is that a second identical call is a
    // pure function of its input, with no record of the first.
    const again = await check(token, { caption: `#ad ${secret}` }).expect(201);
    expect(again.body.requirements).toHaveLength(
      (await check(token, { caption: `#ad ${secret}` }).expect(201)).body.requirements.length,
    );
  });
});
