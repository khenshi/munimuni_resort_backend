import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import {
  HousekeepingMaterialUnitsController,
  HousekeepingMaterialMovementsController,
  HousekeepingMaterialHoldingsController,
  HousekeepingMaterialsController,
} from './housekeeping-inventory.controller';
import { HousekeepingInventoryService } from './housekeeping-inventory.service';

@Module({
  imports: [AuditModule],
  controllers: [
    HousekeepingMaterialUnitsController,
    HousekeepingMaterialsController,
    HousekeepingMaterialMovementsController,
    HousekeepingMaterialHoldingsController,
  ],
  providers: [HousekeepingInventoryService],
  exports: [HousekeepingInventoryService],
})
export class HousekeepingInventoryModule {}
