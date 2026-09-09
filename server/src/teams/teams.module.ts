import { Module } from '@nestjs/common';

import { AccountModule } from '../account/account.module';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import { TeamsController } from './teams.controller';
import { TeamsService } from './teams.service';

/**
 * AccountModule supplies `SubscriptionsService`, which owns the seat limits.
 * The count is enforced where a member is actually added rather than being
 * copied here: one definition of how many people a plan allows.
 */
@Module({
  imports: [AccountModule],
  controllers: [TeamsController, OrganizationsController],
  providers: [TeamsService, OrganizationsService],
  exports: [TeamsService, OrganizationsService],
})
export class TeamsModule {}
