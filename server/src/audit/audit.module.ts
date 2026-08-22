import { Global, Module } from '@nestjs/common';

import { AuditService } from './audit.service';
import { AuditController } from './audit.controller';

/** Global: almost everything eventually needs to record what it did. */
@Global()
@Module({
  providers: [AuditService],
  controllers: [AuditController],
  exports: [AuditService],
})
export class AuditModule {}
