import { Module } from '@nestjs/common';

import { SeedingController } from './seeding.controller';
import { ShippingService } from './shipping.service';

@Module({
  controllers: [SeedingController],
  providers: [ShippingService],
  exports: [ShippingService],
})
export class SeedingModule {}
