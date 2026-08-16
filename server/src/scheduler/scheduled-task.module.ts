import { Global, Module } from '@nestjs/common';

import { ScheduledTaskService } from './scheduled-task.service';

/**
 * Scheduling, separated from the worker that runs the work.
 *
 * Domain services schedule tasks at their own boundaries — an offer books its
 * own expiry the moment it is created — so they need this. The worker needs
 * *them*. Keeping the two apart is what stops that being a cycle, and global
 * because scheduling is a cross-cutting concern in the same way audit is.
 */
@Global()
@Module({
  providers: [ScheduledTaskService],
  exports: [ScheduledTaskService],
})
export class ScheduledTaskModule {}
