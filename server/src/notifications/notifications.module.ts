import { Global, Module } from '@nestjs/common';

import { DealNotifier } from './deal-notifier.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

/**
 * Global, like audit: a deal transition happens in half a dozen modules and
 * every one of them has someone waiting to hear about it.
 */
@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, DealNotifier],
  exports: [NotificationsService, DealNotifier],
})
export class NotificationsModule {}
