import { Module } from '@nestjs/common';

import { SafetyController, SafetyOpsController } from './safety.controller';
import { SafetyService } from './safety.service';

/**
 * Exported because `ChatModule` enforces blocks with it. A block that only
 * existed as a row would be a setting that did nothing.
 */
@Module({
  controllers: [SafetyController, SafetyOpsController],
  providers: [SafetyService],
  exports: [SafetyService],
})
export class SafetyModule {}
