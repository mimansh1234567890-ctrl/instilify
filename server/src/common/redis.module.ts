import { Global, Module } from '@nestjs/common';

import { RedisService } from './redis.service';
import { RedisThrottlerStorage } from './redis-throttler.storage';

/**
 * Global, so the rate limiter's storage can be injected into
 * `ThrottlerModule.forRootAsync` in the root module without importing this one
 * into it and closing a loop.
 */
@Global()
@Module({
  providers: [RedisService, RedisThrottlerStorage],
  exports: [RedisService, RedisThrottlerStorage],
})
export class RedisModule {}
