import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { SystemConfigService } from './system-config.service';

/**
 * Separated from `OperationsModule` for the same reason `SwitchesModule` is:
 * other modules need to READ a setting, and importing the whole control plane —
 * payments, integrity, refunds — to reach one getter invites a cycle for
 * nothing.
 */
@Module({
  imports: [AuditModule],
  providers: [SystemConfigService],
  exports: [SystemConfigService],
})
export class SystemConfigModule {}
