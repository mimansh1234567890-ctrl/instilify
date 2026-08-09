import { Global, Module } from '@nestjs/common';

import { AuditService } from './audit.service';

/** Global: almost everything eventually needs to record what it did. */
@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
