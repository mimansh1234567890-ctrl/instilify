import { Module } from '@nestjs/common';

import { CrmController } from './crm.controller';
import { CrmContactsController } from './crm-contacts.controller';
import { SavedCreatorsService } from './saved-creators.service';
import { CrmService } from './crm.service';

@Module({
  controllers: [CrmController, CrmContactsController],
  providers: [SavedCreatorsService, CrmService],
  exports: [SavedCreatorsService, CrmService],
})
export class CrmModule {}
