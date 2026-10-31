import { Module } from '@nestjs/common';
import { HousekeepingInventoryModule } from '../housekeeping-inventory/housekeeping-inventory.module';
import { LiveSessionPermissionsGuard } from '../auth/guards/live-session-permissions.guard';
import { AuditModule } from '../audit/audit.module';
import {
  HousekeepingAssigneesController,
  HousekeepingController,
  HousekeepingRoomsController,
} from './housekeeping.controller';
import {
  AccommodationUnitMaterialAdditionsController,
  AccommodationTypeMaterialStandardsController,
  HousekeepingTaskTypesController,
} from './housekeeping-catalog.controller';
import { HousekeepingCatalogService } from './housekeeping-catalog.service';
import { HousekeepingService } from './housekeeping.service';

@Module({
  imports: [AuditModule, HousekeepingInventoryModule],
  controllers: [
    HousekeepingController,
    HousekeepingAssigneesController,
    HousekeepingRoomsController,
    HousekeepingTaskTypesController,
    AccommodationTypeMaterialStandardsController,
    AccommodationUnitMaterialAdditionsController,
  ],
  providers: [
    HousekeepingService,
    HousekeepingCatalogService,
    LiveSessionPermissionsGuard,
  ],
  exports: [HousekeepingService],
})
export class HousekeepingModule {}
