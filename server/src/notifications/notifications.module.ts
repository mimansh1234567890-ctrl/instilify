import { Global, Module, forwardRef } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { AutomationsModule } from '../operations/automations.module';

import { DealNotifier } from './deal-notifier.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

/**
 * Global, like audit: a deal transition happens in half a dozen modules and
 * every one of them has someone waiting to hear about it.
 */
@Global()
@Module({
  // AuthModule exports EmailService; forwardRef because auth also reaches
  // for notifications.
  imports: [forwardRef(() => AuthModule), forwardRef(() => AutomationsModule)],
  controllers: [NotificationsController],
  providers: [NotificationsService, DealNotifier],
  exports: [NotificationsService, DealNotifier],
})
export class NotificationsModule {}
