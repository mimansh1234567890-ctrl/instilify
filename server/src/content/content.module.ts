import { Module } from '@nestjs/common';

import { ContentController } from './content.controller';
import { ContentService } from './content.service';
import { AICaptionGeneratorService } from './ai-caption-generator.service';

/**
 * The verified work record. Exports the service because the milestone approval
 * transition is what creates content — there is no route that does.
 */
@Module({
  controllers: [ContentController],
  providers: [ContentService, AICaptionGeneratorService],
  exports: [ContentService],
})
export class ContentModule {}
