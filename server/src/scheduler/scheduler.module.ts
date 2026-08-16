import { Module } from '@nestjs/common';

import { OffersModule } from '../offers/offers.module';
import { ScheduledTaskModule } from './scheduled-task.module';
import { SchedulerWorker } from './worker.service';
import { TaskHandlersService } from './task-handlers.service';

/**
 * The worker and its nine jobs.
 *
 * Imports the domain services it orchestrates. It reimplements none of them —
 * offer expiry is `OffersService.expireIfDue`, and no handler here moves money.
 */
@Module({
  imports: [ScheduledTaskModule, OffersModule],
  providers: [TaskHandlersService, SchedulerWorker],
  exports: [SchedulerWorker],
})
export class SchedulerModule {}
