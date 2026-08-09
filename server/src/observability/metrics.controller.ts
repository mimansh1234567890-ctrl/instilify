import { Controller, ForbiddenException, Get, Headers, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { timingSafeEqual } from 'crypto';
import type { Response } from 'express';

import { MetricsService } from './metrics.service';

/**
 * The scrape endpoint.
 *
 * Not public. Metrics describe request volumes, route names and process
 * internals — a free map of the system and a rough read on how the business is
 * doing. When METRICS_TOKEN is set it is required; when it is not, the
 * endpoint only answers on a non-production server, so forgetting to set it
 * fails closed rather than publishing everything.
 */
@ApiExcludeController()
// A scrape every 15 seconds would otherwise spend the rate limit.
@SkipThrottle()
@Controller('metrics')
export class MetricsController {
  constructor(
    private metrics: MetricsService,
    private config: ConfigService,
  ) {}

  @Get()
  async scrape(@Headers('authorization') auth: string | undefined, @Res() res: Response) {
    const token = this.config.get<string>('METRICS_TOKEN');

    if (token) {
      const given = auth?.replace(/^Bearer\s+/i, '') ?? '';
      const a = Buffer.from(given);
      const b = Buffer.from(token);
      // Constant time: a plain === leaks the token a character at a time.
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        throw new ForbiddenException('Invalid metrics token');
      }
    } else if (this.config.get('NODE_ENV') === 'production') {
      throw new ForbiddenException('METRICS_TOKEN is not configured');
    }

    res.setHeader('Content-Type', this.metrics.registry.contentType);
    res.send(await this.metrics.scrape());
  }
}
