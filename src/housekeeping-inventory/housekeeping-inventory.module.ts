import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import {
  HousekeepingMaterialMovementsController,
  HousekeepingMaterialsController,
} from './housekeeping-inventory.controller';
import { HousekeepingInventoryService } from './housekeeping-inventory.service';

@Module({
  imports: [AuditModule],
  controllers: [
    HousekeepingMaterialsController,
    HousekeepingMaterialMovementsController,
  ],
  providers: [HousekeepingInventoryService],
  exports: [HousekeepingInventoryService],
})
export class HousekeepingInventoryModule {}
