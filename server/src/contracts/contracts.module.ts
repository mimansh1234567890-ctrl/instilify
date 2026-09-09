import { Module } from '@nestjs/common';

import { ContractsController } from './contracts.controller';
import { ContractsService } from './contracts.service';
import { ContractTemplatesController } from './templates.controller';
import { ContractTemplatesService } from './templates.service';

@Module({
  controllers: [ContractsController, ContractTemplatesController],
  providers: [ContractsService, ContractTemplatesService],
  exports: [ContractsService, ContractTemplatesService],
})
export class ContractsModule {}
