import { Module } from '@nestjs/common';

import { SwitchesService } from './switches.service';

/**
 * The switches on their own, with no controller.
 *
 * WalletModule needs this service on the funding path, and importing
 * OperationsModule to get it pulled in the whole control plane — its controller
 * and its own imports — which cost the application `/auth/sessions` entirely.
 * The route simply stopped being registered, and only CI's end-to-end run said
 * so.
 *
 * A provider that other modules need should not drag a controller behind it.
 * This module has nothing to declare but the service.
 */
@Module({
  providers: [SwitchesService],
  exports: [SwitchesService],
})
export class SwitchesModule {}
