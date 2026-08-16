import { Module } from '@nestjs/common';

import { TrustController } from './trust.controller';
import { TrustService } from './trust.service';

/** Trust derived from verified system facts, and nothing else. */
@Module({
  controllers: [TrustController],
  providers: [TrustService],
  exports: [TrustService],
})
export class TrustModule {}
