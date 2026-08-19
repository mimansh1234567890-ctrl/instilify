import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { UserRole } from '@prisma/client';

import { PrismaService } from '../src/common/prisma.service';
import { encryptSecret } from '../src/auth/secret-crypto';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The check that decides whether a restored database is usable rather than
 * merely present. Its whole value is catching a mismatched encryption key, so
 * that is what these exercise.
 */
describe('restore check (e2e)', () => {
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

  const staffToken = async (email: string) => {
    await http.post('/auth/register')
      .send({ name: 'ops', email, password: 'password123', role: 'CREATOR' }).expect(201);
    await prisma.user.update({ where: { email }, data: { role: UserRole.ADMIN } });
    const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
    return res.body.accessToken as string;
  };

  it('is staff-only', async () => {
    const res = await http.post('/auth/register')
      .send({ name: 'x', email: 'rc-nosy@instilify.com', password: 'password123', role: 'CREATOR' })
      .expect(201);
    expect((await http.get('/ops/restore-check').set(auth(res.body.accessToken))).status).toBe(403);
    expect((await http.get('/ops/restore-check')).status).toBe(401);
  });

  it('passes on a database whose secrets decrypt', async () => {
    const token = await staffToken('rc-ok@instilify.com');
    const res = await http.get('/ops/restore-check').set(auth(token)).expect(200);

    expect(res.body.ok).toBe(true);
    expect(res.body.problems).toEqual([]);
    expect(res.body.counts.users).toBeGreaterThan(0);
  });

  it('reports an enrolment it cannot decrypt, which is the mismatched-key case', async () => {
    const token = await staffToken('rc-badkey@instilify.com');
    const user = await prisma.user.findUnique({ where: { email: 'rc-badkey@instilify.com' } });

    // Exactly what a restore under a different key leaves behind: valid
    // ciphertext this server cannot read.
    await prisma.twoFactor.create({
      data: {
        userId: user!.id,
        secretEnc: encryptSecret('JBSWY3DPEHPK3PXP', 'a-completely-different-encryption-key-here'),
        enabled: true,
      },
    });

    const res = await http.get('/ops/restore-check').set(auth(token)).expect(200);

    expect(res.body.ok).toBe(false);
    expect(res.body.twoFactor.undecryptable).toBe(1);
    expect(res.body.problems.join(' ')).toMatch(/TWO_FACTOR_ENCRYPTION_KEY does not match/);
  });

  it('counts a readable enrolment as fine', async () => {
    const token = await staffToken('rc-goodkey@instilify.com');
    const user = await prisma.user.findUnique({ where: { email: 'rc-goodkey@instilify.com' } });

    await prisma.twoFactor.create({
      data: {
        userId: user!.id,
        secretEnc: encryptSecret('JBSWY3DPEHPK3PXP', process.env.TWO_FACTOR_ENCRYPTION_KEY!),
        enabled: true,
      },
    });

    const res = await http.get('/ops/restore-check').set(auth(token)).expect(200);
    expect(res.body.twoFactor).toMatchObject({ enrolled: 1, decryptable: 1, undecryptable: 0 });
    expect(res.body.ok).toBe(true);
  });

  it('never returns a secret or any part of one', async () => {
    const token = await staffToken('rc-leak@instilify.com');
    const user = await prisma.user.findUnique({ where: { email: 'rc-leak@instilify.com' } });
    const secret = 'JBSWY3DPEHPK3PXP';

    await prisma.twoFactor.create({
      data: {
        userId: user!.id,
        secretEnc: encryptSecret(secret, process.env.TWO_FACTOR_ENCRYPTION_KEY!),
        enabled: true,
      },
    });

    const res = await http.get('/ops/restore-check').set(auth(token)).expect(200);
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(secret);
    expect(body).not.toContain('secretEnc');
    expect(body).not.toMatch(/v1:/);
  });

  it('says what it does not cover, so a pass is not over-read', async () => {
    const token = await staffToken('rc-scope@instilify.com');
    const res = await http.get('/ops/restore-check').set(auth(token)).expect(200);
    expect(res.body.alsoRun).toMatch(/ops\/integrity/);
  });
});
