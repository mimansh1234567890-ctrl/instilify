import { Module } from '@nestjs/common';

import { CrmController } from './crm.controller';
import { SavedCreatorsService } from './saved-creators.service';

@Module({
  controllers: [CrmController],
  providers: [SavedCreatorsService],
  exports: [SavedCreatorsService],
})
export class CrmModule {}
