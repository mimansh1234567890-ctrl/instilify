import { Module } from '@nestjs/common';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import { TeamsController } from './teams.controller';
import { TeamsService } from './teams.service';

@Module({
  controllers: [TeamsController, OrganizationsController],
  providers: [TeamsService, OrganizationsService],
  exports: [TeamsService, OrganizationsService],
})
export class TeamsModule {}
