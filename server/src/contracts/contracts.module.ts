import { Module } from '@nestjs/common';

import { ContractsController } from './contracts.controller';
import { ContractsService } from './contracts.service';
import { ContractTemplatesController } from './templates.controller';
import { ContractTemplatesService } from './templates.service';

@Module({
  /*
   * ORDER MATTERS. `ContractsController` has `@Get(':id')`, which Nest matches
   * in declaration order — registered first, it swallowed
   * `GET /contracts/templates` and answered it as `findById('templates')`.
   * The literal route has to be registered first.
   */
  controllers: [ContractTemplatesController, ContractsController],
  providers: [ContractsService, ContractTemplatesService],
  exports: [ContractsService, ContractTemplatesService],
})
export class ContractsModule {}
