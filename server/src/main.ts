import { Logger, RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { ConfigService } from '@nestjs/config';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { configureApp } from './app-setup';

async function bootstrap() {
  // rawBody keeps the exact bytes the provider signed. Without it Nest hands
  // the controller a parsed object and every webhook signature check fails —
  // which is why the verification code that already existed could never work.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  const config = app.get(ConfigService);
  const isProd = config.get('NODE_ENV') === 'production';

  /**
   * How many proxies sit in front of this process.
   *
   * Unset, Express reports the socket address, so behind a load balancer every
   * user resolves to the balancer's IP: one shared rate-limit bucket that a
   * single noisy client can exhaust for everyone, and `lastLoginIp` recording
   * the proxy rather than the user.
   *
   * A hop count, never `true`. `trust proxy: true` tells Express to believe the
   * left-most X-Forwarded-For entry, which the client writes — that would let
   * anyone forge an IP and get a fresh rate-limit bucket per request. A count
   * makes Express take the Nth address from the right, which only our own
   * infrastructure controls. Default 0: direct exposure, trust nothing.
   */
  const proxyHops = Number(config.get('TRUSTED_PROXY_HOPS') ?? 0);
  app.set('trust proxy', Number.isFinite(proxyHops) && proxyHops > 0 ? proxyHops : false);

  // Everything that validates a request lives in one place, shared with the
  // e2e bootstrap so the tested app and the shipped app cannot drift.
  configureApp(app);

  // Security headers. contentSecurityPolicy is off because this process serves
  // JSON, not HTML — the only HTML is Swagger, which the default CSP breaks.
  app.use(helmet({ contentSecurityPolicy: false }));

  // CORS: a comma-separated allowlist rather than a single origin, since the
  // marketing site and the app are served from different hosts.
  const origins = config
    .get<string>('CORS_ORIGIN', 'http://localhost:8081,http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.enableCors({
    // Native apps send no Origin header at all — allow those through.
    // Explicitly `undefined`, not falsy: browsers send `origin: null` for
    // sandboxed iframes and opaque-origin contexts, and treating that as
    // "no origin" lets an attacker bypass CORS from a crafted page.
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) =>
      cb(null, origin === undefined || origins.includes(origin)),
    credentials: true,
  });

  app.useWebSocketAdapter(new IoAdapter(app));

  /**
   * The prefix has to be set before the Swagger document is generated,
   * otherwise every path in the docs is missing /api and none of the examples
   * work against the running server.
   *
   * `GET /t/:code` is excluded, and it is the one route that has to be.
   *
   * It is a creator's shareable tracking link — pasted into a bio, a story, a
   * WhatsApp message — and it was reachable only at `/api/t/:code` while the
   * app copied `https://api.instilify.com/t/<code>` to the clipboard. Every
   * link a creator ever shared was a 404: the buyer saw nothing, no conversion
   * was recorded, and no commission accrued.
   *
   * Nothing caught it because the e2e app is booted without the prefix, so the
   * short path works there and only there. The screen that copies the link was
   * itself unreachable, so nobody used it and nobody found out.
   *
   * Excluded rather than fixed in the client because a link people paste in
   * public should be short. `POST /t/:code/convert` keeps the prefix — a
   * brand's server calls it, and it is not shared with anybody.
   */
  app.setGlobalPrefix('api', {
    exclude: [{ path: 't/:code', method: RequestMethod.GET }],
  });

  // Docs describe every endpoint and payload. Available in all environments —
  // API consumers need the reference, and ops endpoints are excluded via
  // @ApiExcludeController so nothing sensitive leaks.
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Instilify API')
    .setDescription('Creator Commerce Operating System — REST API')
    .setVersion('1.0')
    .addBearerAuth()
    .addServer(isProd ? 'https://instilify-api.onrender.com' : `http://localhost:${config.get('PORT', 3001)}`)
    .setContact('Instilify Support', 'https://instilify.com/support', 'support@instilify.com')
    .setLicense('Proprietary', 'https://instilify.com/terms')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, swaggerConfig));

  // Lets Prisma close its pool on SIGTERM instead of dropping connections.
  app.enableShutdownHooks();

  const logger = new Logger('Bootstrap');
  const port = config.get('PORT', 3001);
  await app.listen(port);
  logger.log(`Instilify API running on http://localhost:${port}/api`);
  if (!isProd) logger.log(`Swagger docs at http://localhost:${port}/api/docs`);
}

/**
 * A failed boot has to end the process, not just log.
 *
 * This was a bare `bootstrap()`. Environment validation threw exactly as
 * intended — the container printed all seventeen missing variables and
 * "Refusing to start" — and then the process stayed up, because Nest's
 * ExceptionHandler logs the rejection and something keeps the event loop
 * alive. Verified against the built image: it ran for over two minutes and had
 * to be killed.
 *
 * That is the difference between failing closed and appearing to. An
 * orchestrator sees a container in `running`, so the rollout does not abort; it
 * waits for the liveness probe to fail three times and then sits in a degraded
 * state. A non-zero exit is what stops a bad release from going out.
 */
bootstrap().catch((err) => {
  // The validator has already printed what is wrong and why. This is the exit,
  // and a last resort for anything that failed before it could report itself.
  if (!(err instanceof Error) || !/Invalid environment/.test(err.message)) {
    // eslint-disable-next-line no-console
    console.error('Bootstrap failed:', err);
  }
  process.exit(1);
});
