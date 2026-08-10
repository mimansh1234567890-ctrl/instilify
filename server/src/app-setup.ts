import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * The application configuration that is not deployment-specific.
 *
 * Shared by main.ts and the e2e bootstrap so the two cannot drift — the body
 * limit, the validation pipe and the prototype-pollution guard are security
 * behaviour, and an e2e suite that booted the app without them would be
 * testing a different application than the one that ships. Helmet, CORS, the
 * global prefix and Swagger stay in main.ts, because those are about how the
 * process is exposed, not how a request is validated.
 */
export function configureApp(app: NestExpressApplication): void {
  // Body parsing FIRST, so the pollution guard below has a parsed body to
  // inspect. An explicit 1 MB cap rather than trusting body-parser's 100 kb
  // default — uploads never pass through this process, they go to object
  // storage via a presigned URL, so a JSON body past 1 MB is a mistake or an
  // attempt and returns 413 (mapped in AllExceptionsFilter). useBodyParser
  // keeps rawBody's verify hook, so webhook signature checks still see the
  // exact bytes.
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '1mb', extended: true });

  // Reject bodies carrying prototype-pollution keys. Runs after parsing, so it
  // sees the real body.
  //
  // JSON.parse in V8 already treats `__proto__` as a plain own property rather
  // than the prototype, and every mutating service filters to an explicit
  // field list, so this is not a live hole. It refuses such a body anyway, as
  // cheap defence in depth: these keys are never legitimate in a request, so a
  // 400 costs a real caller nothing.
  const POLLUTION_KEYS = ['__proto__', 'constructor', 'prototype'];
  const hasPollution = (value: unknown, depth = 0): boolean => {
    if (depth > 6 || value === null || typeof value !== 'object') return false;
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (POLLUTION_KEYS.includes(key)) return true;
      if (hasPollution((value as Record<string, unknown>)[key], depth + 1)) return true;
    }
    return false;
  };
  app.use((req: { body?: unknown }, res: { status: (n: number) => { json: (b: unknown) => void } }, next: () => void) => {
    if (req.body && hasPollution(req.body)) {
      return res.status(400).json({ message: 'Request contains a disallowed key', statusCode: 400 });
    }
    next();
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
}
