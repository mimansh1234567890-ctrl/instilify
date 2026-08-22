import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Nest matches routes in declaration order, so `content/:id` declared above the
 * literal paths swallowed every one of them: a request for `content/documents`
 * reached the by-id handler, found no content with the id "documents", and
 * returned a 404 that read as a missing feature rather than a shadowed route.
 *
 * Six endpoints were dark because of one line's position. These fail if it
 * moves back.
 */
describe('content route ordering (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const token = async (email: string) => {
    const res = await http.post('/auth/register')
      .send({ name: 'c', email, password: 'password123', role: 'CREATOR' }).expect(201);
    return res.body.accessToken as string;
  };

  const LITERAL = [
    ['content/library', 'assets'],
    ['content/performance', 'metrics'],
    ['content/reviews', 'reviews'],
    ['content/schedule', 'scheduled'],
    ['content/documents', 'documents'],
    ['content/files', 'files'],
  ] as const;

  it.each(LITERAL)('serves /%s rather than treating it as an id', async (path, key) => {
    const t = await token(`ro-${path.replace(/\W/g, '')}@instilify.com`);
    const res = await http.get(`/${path}`).set(auth(t));

    expect(res.status).toBe(200);
    // The by-id handler would 404 with "Content not found"; this proves the
    // literal route was reached instead.
    expect(res.body).toHaveProperty(key);
  });

  it('still resolves a genuine content id through the parameterised route', async () => {
    const t = await token('ro-byid@instilify.com');
    // An id that does not exist must 404 from the by-id handler — that route
    // has to keep working, just after the literal ones.
    const res = await http.get('/content/00000000-0000-0000-0000-000000000000').set(auth(t));
    expect(res.status).toBe(404);
  });

  it('requires a session for every one of them', async () => {
    for (const [path] of LITERAL) {
      expect((await http.get(`/${path}`)).status).toBe(401);
    }
  });
});
