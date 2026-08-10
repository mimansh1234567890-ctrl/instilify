import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  // rawBody keeps the exact bytes the provider signed. Without it Nest hands
  // the controller a parsed object and every webhook signature check fails —
  // which is why the verification code that already existed could never work.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  const config = app.get(ConfigService);
  const isProd = config.get('NODE_ENV') === 'production';

  // An explicit cap, rather than trusting body-parser's 100 kb default to be
  // what we meant. JSON bodies here are campaign briefs and pitches, not media
  // — uploads go through the presigned-URL path straight to object storage,
  // never through this process. Anything past 1 MB is a mistake or an attempt,
  // and now returns 413 (mapped in AllExceptionsFilter) instead of being
  // reported as a server fault. useBodyParser keeps rawBody's verify hook, so
  // webhook signature checks still see the exact bytes.
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '1mb', extended: true });

  // Security headers. contentSecurityPolicy is off because this process serves
  // JSON, not HTML — the only HTML is Swagger, which the default CSP breaks.
  app.use(helmet({ contentSecurityPolicy: false }));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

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

  const port = config.get('PORT', 3001);
  await app.listen(port);
  console.log(`Instilify API running on http://localhost:${port}/api`);
  if (!isProd) console.log(`Swagger docs at http://localhost:${port}/api/docs`);
}

bootstrap();
