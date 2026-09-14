import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';
import {
  DELIBERATELY_NOT_PROTECTED,
  PROTECTED_FIELDS,
  assertNoProtectedFields,
  findProtectedFields,
} from './protected-fields';

assertTestDatabase();

/**
 * Secrets must not cross the API boundary — today, and after the next careless
 * edit.
 *
 * The authorization and privacy pass (`docs/AUTHORIZATION_PRIVACY_MATRIX.md`)
 * read every query against a secret-bearing model and found no leak. That
 * conclusion was reached by *reading*, which protects the code as it was that
 * afternoon and nothing after it. A `return user` or a `...user` added in six
 * months would undo it silently, because the leak would be a field appearing in
 * a response that nobody re-reads.
 *
 * So this asserts the property against **real serialised responses** — actual
 * HTTP bodies from a booted application, not TypeScript types and not Prisma
 * queries, because neither of those is what reaches the client.
 *
 * ── What it does not prove ─────────────────────────────────────────────
 *
 * It does not cover every endpoint; it covers representative boundaries chosen
 * by risk. It says nothing about whether a caller should see a given *business*
 * field — that is authorization, answered elsewhere. And it asserts nothing
 * about what the backend loads: `auth.service.ts` must read `passwordHash` to
 * check a password.
 */
describe('serialization guard (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  /**
   * Checks every surface that answered, and returns how many did.
   *
   * A route that refuses cannot leak, so a 4xx is skipped — but skipping
   * silently is how a guard becomes decorative: rename a route and every
   * surface 404s, every assertion passes, and nothing is being checked. The
   * count is returned so each block can insist it actually read some bodies.
   */
  const inspect = async (surfaces: [string, request.Test][]): Promise<number> => {
    let checked = 0;
    for (const [label, req] of surfaces) {
      const res = await req;
      if (res.status >= 400) continue;
      assertNoProtectedFields(res.body, `${label} → ${res.status}`);
      checked++;
    }
    return checked;
  };

  const user = async (email: string, role: 'CREATOR' | 'BRAND') => {
    const res = await http
      .post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    const id = JSON.parse(
      Buffer.from(res.body.accessToken.split('.')[1], 'base64').toString(),
    ).sub as string;
    return { token: res.body.accessToken as string, id };
  };

  // ── The matcher itself ───────────────────────────────────────────────
  //
  // A guard that cannot be trusted to be precise gets disabled the first time
  // it cries wolf, so its precision is asserted before it is relied on.

  describe('the matcher', () => {
    it('finds a secret nested inside arrays and objects, and says where', () => {
      const payload = {
        creators: [
          { name: 'A', accounts: [{ platform: 'INSTAGRAM', accessTokenEnc: 'ct' }] },
        ],
      };
      expect(findProtectedFields(payload)).toEqual([
        '$.creators[0].accounts[0].accessTokenEnc',
      ]);
    });

    it('catches a protected key even when its value is null', () => {
      // The shape is the leak. A field that is null today is populated the day
      // somebody backfills it.
      expect(findProtectedFields({ user: { passwordHash: null } })).toEqual([
        '$.user.passwordHash',
      ]);
    });

    it('catches anything ending in Enc, including a field nobody has added yet', () => {
      // The rule that keeps this file from rotting: the registry lists what
      // exists, the convention covers what comes next.
      expect(findProtectedFields({ webhookSecretEnc: 'x' })).toEqual(['$.webhookSecretEnc']);
    });

    it('does not cry wolf on names that merely contain a scary substring', () => {
      const honest = {
        hashtags: ['#ad'],
        tokensUsed: 412,
        tokenExpiresAt: '2026-01-01',
        credentialId: 'pk_1',
        signature: 'abc',
        termsHash: 'def',
        secretaryName: 'Priya',
        ipHash: 'sha',
      };
      expect(findProtectedFields(honest)).toEqual([]);
    });

    it('keeps the two lists disjoint, so nothing is both protected and allowed', () => {
      const overlap = PROTECTED_FIELDS.filter((f) => DELIBERATELY_NOT_PROTECTED.includes(f));
      expect(overlap).toEqual([]);
    });

    it('survives a cycle rather than hanging', () => {
      const a: Record<string, unknown> = { name: 'a' };
      a.self = a;
      expect(() => findProtectedFields(a)).not.toThrow();
    });
  });

  // ── Real response boundaries ─────────────────────────────────────────

  describe('authenticated user and public profile', () => {
    it('never returns a credential on any profile surface', async () => {
      const creator = await user('ser-creator@instilify.com', 'CREATOR');
      const brand = await user('ser-brand@instilify.com', 'BRAND');

      // The account that owns the secrets is the one most likely to leak them.
      const surfaces: [string, request.Test][] = [
        ['GET /users/me', http.get('/users/me').set(auth(creator.token))],
        ['GET /profile', http.get('/profile').set(auth(creator.token))],
        [
          'GET /users/:id (a stranger looking)',
          http.get(`/users/${creator.id}`).set(auth(brand.token)),
        ],
        ['GET /discover/creators', http.get('/discover/creators').set(auth(brand.token))],
        ['GET /search?q=ser', http.get('/search?q=ser').set(auth(brand.token))],
      ];

      const checked = await inspect(surfaces);
      // A guard that skipped every surface would pass silently. It must have
      // actually read bodies to have proved anything.
      expect(checked).toBeGreaterThanOrEqual(3);
    });

    it('returns the password hash to nobody, including its owner', async () => {
      // Stated separately because it is the single field whose exposure would
      // matter most, and `findById` strips it by destructuring — a pattern one
      // careless edit undoes.
      const creator = await user('ser-hash@instilify.com', 'CREATOR');
      const res = await http.get('/users/me').set(auth(creator.token)).expect(200);

      expect(JSON.stringify(res.body)).not.toContain('passwordHash');
      const stored = await prisma.user.findUnique({ where: { id: creator.id } });
      expect(stored?.passwordHash).toBeTruthy(); // it exists; it just never ships
    });
  });

  describe('financial surfaces', () => {
    it('never returns a credential from wallet, escrow, invoices or tax', async () => {
      const creator = await user('ser-money@instilify.com', 'CREATOR');

      const surfaces: [string, request.Test][] = [
        ['GET /wallet', http.get('/wallet').set(auth(creator.token))],
        ['GET /wallet/balance', http.get('/wallet/balance').set(auth(creator.token))],
        ['GET /wallet/escrows', http.get('/wallet/escrows').set(auth(creator.token))],
        ['GET /wallet/payouts', http.get('/wallet/payouts').set(auth(creator.token))],
        ['GET /invoices', http.get('/invoices').set(auth(creator.token))],
        ['GET /tax', http.get('/tax').set(auth(creator.token))],
        ['GET /earnings', http.get('/earnings').set(auth(creator.token))],
      ];

      const checked = await inspect(surfaces);
      expect(checked).toBeGreaterThanOrEqual(4);
    });

    it('returns the last four of a PAN and never the ciphertext', async () => {
      // The tax surface is the one that holds a national identifier, and
      // `panLast4` existing is exactly why `panEnc` must not.
      const creator = await user('ser-pan@instilify.com', 'CREATOR');
      const res = await http.get('/tax').set(auth(creator.token));
      if (res.status < 400) {
        assertNoProtectedFields(res.body, 'GET /tax');
        expect(JSON.stringify(res.body)).not.toContain('panEnc');
      }
    });
  });

  describe('social accounts — where the OAuth tokens live', () => {
    it('never returns an access or refresh token', async () => {
      const creator = await user('ser-social@instilify.com', 'CREATOR');
      const res = await http.get('/social/accounts').set(auth(creator.token));
      if (res.status < 400) {
        assertNoProtectedFields(res.body, 'GET /social/accounts');
      }
    });
  });

  describe('messaging', () => {
    it('never returns a credential from conversations or messages', async () => {
      const creator = await user('ser-chat-a@instilify.com', 'CREATOR');
      const res = await http.get('/chat/conversations').set(auth(creator.token));
      if (res.status < 400) {
        assertNoProtectedFields(res.body, 'GET /chat/conversations');
      }
    });
  });

  describe('organisation and agency', () => {
    it('never returns a credential from org or agency surfaces', async () => {
      /**
       * The org has to exist, or this block proves nothing.
       *
       * The first version asked a freshly registered brand for `/agency/roster`
       * and `/organizations/mine`. A brand with no organisation gets a 4xx from
       * every one of them, so every surface was skipped and the block passed
       * having read zero bodies — which is precisely why `inspect` counts.
       * The count caught it before this shipped.
       */
      const owner = await user('ser-org@instilify.com', 'BRAND');
      await http
        .post('/organizations')
        .set(auth(owner.token))
        .send({ name: 'Serialization Agency' })
        .expect(201);

      const surfaces: [string, request.Test][] = [
        ['GET /organizations/current', http.get('/organizations/current').set(auth(owner.token))],
        ['GET /agency/dashboard', http.get('/agency/dashboard').set(auth(owner.token))],
        ['GET /agency/roster', http.get('/agency/roster').set(auth(owner.token))],
        ['GET /agency/clients', http.get('/agency/clients').set(auth(owner.token))],
        ['GET /agency/billing', http.get('/agency/billing').set(auth(owner.token))],
      ];

      // The owner outranks the `admin` gate, so the money routes answer too —
      // which is the half of this surface most worth inspecting.
      const checked = await inspect(surfaces);
      expect(checked).toBeGreaterThanOrEqual(4);
    });
  });

  describe('error payloads', () => {
    it('does not serialise a secret into a refusal', async () => {
      /**
       * A thrown ORM object can carry the row that caused it. Checked without
       * asking for a stack trace: the assertion is on the body the client
       * receives, whatever the filter chose to put there.
       */
      const creator = await user('ser-err@instilify.com', 'CREATOR');

      const refusals: [string, request.Test][] = [
        ['bad login', http.post('/auth/login').send({ email: 'ser-err@instilify.com', password: 'wrong' })],
        ['unknown escrow', http.get('/wallet/escrow/does-not-exist/releasable').set(auth(creator.token))],
        ['unauthenticated', http.get('/users/me')],
        ['malformed payout', http.post('/wallet/payout').set(auth(creator.token)).send({ amount: -1 })],
      ];

      for (const [label, req] of refusals) {
        const res = await req;
        expect(res.status).toBeGreaterThanOrEqual(400);
        assertNoProtectedFields(res.body, `${label} → ${res.status}`);
      }
    });
  });
});
