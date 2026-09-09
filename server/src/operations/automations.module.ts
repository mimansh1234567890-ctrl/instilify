import { Module, forwardRef } from '@nestjs/common';

import { NotificationsModule } from '../notifications/notifications.module';
import { AutomationsService } from './automations.service';

/**
 * The rules engine on its own, with no controller — the same separation
 * `SwitchesModule` and `SystemConfigModule` already have, and for the same
 * reason: a provider other modules need should not drag a controller and the
 * whole control plane behind it.
 *
 * `forwardRef` because the dependency genuinely runs both ways: an automation's
 * `notify` action writes a notification, and `DealNotifier` is where automations
 * are fired from. That is the one integration point rather than eight — every
 * trigger this engine declares is already an event `DealNotifier` carries, so
 * hooking it there means no domain service has to know automations exist.
 */
@Module({
  imports: [forwardRef(() => NotificationsModule)],
  providers: [AutomationsService],
  exports: [AutomationsService],
})
export class AutomationsModule {}
