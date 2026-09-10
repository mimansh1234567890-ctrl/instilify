import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { RefundsService } from './refunds.service';

/**
 * One refund abstraction, shared by cancellation and dispute resolution.
 *
 * Separate from either caller because it belongs to neither: both need the same
 * durable-intent-then-provider-call discipline, and the previous split — one
 * path with a `Refund` row and one without — is what let a dispute refund
 * leave the provider with nothing on record to settle it against.
 */
@Module({
  imports: [PaymentsModule, AuditModule, NotificationsModule],
  providers: [RefundsService],
  exports: [RefundsService],
})
export class RefundsModule {}
