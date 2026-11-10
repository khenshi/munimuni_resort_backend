import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import {
  HousekeepingInventoryLocationsController,
  HousekeepingMaterialUnitsController,
  HousekeepingMaterialMovementsController,
  HousekeepingMaterialBalancesController,
  HousekeepingMaterialsController,
} from './housekeeping-inventory.controller';
import { HousekeepingInventoryService } from './housekeeping-inventory.service';

@Module({
  imports: [AuditModule],
  controllers: [
    HousekeepingInventoryLocationsController,
    HousekeepingMaterialUnitsController,
    HousekeepingMaterialsController,
    HousekeepingMaterialMovementsController,
    HousekeepingMaterialBalancesController,
  ],
  providers: [HousekeepingInventoryService],
  exports: [HousekeepingInventoryService],
})
export class HousekeepingInventoryModule {}
