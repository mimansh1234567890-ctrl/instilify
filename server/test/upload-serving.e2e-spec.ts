import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

/**
 * What a stored file is served AS.
 *
 * The storage unit spec covers what gets in: type read from the bytes rather
 * than the name, an executable renamed .jpg refused, HTML refused, path
 * traversal refused, signatures that cannot be reused or re-dated.
 *
 * It does not cover what happens on the way out, and that is the half that
 * makes an accepted file harmless. A GIF89a header followed by an HTML body is
 * a real GIF by every magic-byte test, so the allowlist accepts it — correctly.
 * What stops it being a script on Instilify's own origin is the response:
 * `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and a
 * Content-Type taken from the sniffed bytes rather than anything the client
 * claimed.
 *
 * Confirmed by hand against a running server before this was written; this is
 * the version that keeps confirming it.
 */
describe('serving an uploaded file (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  /** GIF magic bytes, then a script. Genuinely a GIF; also genuinely HTML. */
  const POLYGLOT = Buffer.from('GIF89a<html><script>alert(1)</script></html>');

  beforeAll(async () => {
    assertTestDatabase();
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => closeE2E(app));
  beforeEach(async () => resetDb(app));

  const creator = async (email: string) => {
    const res = await http.post('/auth/register')
      .send({ name: 'Uploader', email, password: 'password123', role: 'CREATOR' }).expect(201);
    return res.body.accessToken as string;
  };

  it('refuses the file types that turn a host into an XSS host', async () => {
    const token = await creator('up-refuse@instilify.com');

    const cases: [string, string, Buffer][] = [
      ['evil.png', 'image/png', Buffer.from('<html><script>alert(1)</script></html>')],
      ['evil.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
      ['shell.pdf', 'application/pdf', Buffer.from('#!/bin/sh\necho pwned\n')],
    ];

    for (const [name, claimed, body] of cases) {
      const res = await http.post('/uploads').set(auth(token)).attach('file', body, { filename: name, contentType: claimed });
      // 415: the bytes were read, and they are not on the allowlist. The
      // claimed Content-Type got it nowhere.
      expect(res.status).toBe(415);
    }
  });

  it('serves an accepted polyglot as an attachment that cannot execute', async () => {
    const token = await creator('up-polyglot@instilify.com');

    const uploaded = await http.post('/uploads').set(auth(token))
      .attach('file', POLYGLOT, { filename: 'p.gif', contentType: 'image/gif' })
      .expect(201);

    const url: string = uploaded.body.url;
    expect(url).toContain('/api/files/');

    // The key is the server's, not the client's filename.
    const key = decodeURIComponent(url.split('?')[0]);
    expect(key).not.toContain('p.gif');
    expect(key).toMatch(/\.gif$/);

    const served = await http.get(url.replace(/^\/api/, '')).expect(200);

    // Read from the bytes, not from what was claimed.
    expect(served.headers['content-type']).toContain('image/gif');
    // Downloaded, never rendered as a page on our own origin.
    expect(served.headers['content-disposition']).toContain('attachment');
    // And the browser is told not to re-guess.
    expect(served.headers['x-content-type-options']).toBe('nosniff');
  });

  it('will not serve the same file without its signature', async () => {
    const token = await creator('up-unsigned@instilify.com');
    const uploaded = await http.post('/uploads').set(auth(token))
      .attach('file', POLYGLOT, { filename: 'p.gif', contentType: 'image/gif' })
      .expect(201);

    const path = uploaded.body.url.replace(/^\/api/, '');
    const unsigned = path.split('?')[0];

    // Signed, it serves. Stripped of the query, it does not — the signature is
    // the credential, so this is the whole access control on the route.
    await http.get(path).expect(200);
    const bare = await http.get(unsigned);
    expect(bare.status).toBeGreaterThanOrEqual(400);
  });
});
