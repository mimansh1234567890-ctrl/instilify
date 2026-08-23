import { Logger } from '@nestjs/common';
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
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) =>
      cb(null, !origin || origins.includes(origin)),
    credentials: true,
  });

  app.useWebSocketAdapter(new IoAdapter(app));

  // The prefix has to be set before the Swagger document is generated,
  // otherwise every path in the docs is missing /api and none of the examples
  // work against the running server.
  app.setGlobalPrefix('api');

  // Docs describe every endpoint and payload — useful locally, an inventory
  // for anyone else in production.
  if (!isProd) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Instilify API')
      .setDescription('Creator Commerce Operating System — REST API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, swaggerConfig));
  }

  // Lets Prisma close its pool on SIGTERM instead of dropping connections.
  app.enableShutdownHooks();

  const logger = new Logger('Bootstrap');
  const port = config.get('PORT', 3001);
  await app.listen(port);
  logger.log(`Instilify API running on http://localhost:${port}/api`);
  if (!isProd) logger.log(`Swagger docs at http://localhost:${port}/api/docs`);
}

bootstrap();
