import { Module } from '@nestjs/common';
import { LiveSessionPermissionsGuard } from '../auth/guards/live-session-permissions.guard';
import { AuditModule } from '../audit/audit.module';
import {
  HousekeepingAssigneesController,
  HousekeepingController,
} from './housekeeping.controller';
import { HousekeepingService } from './housekeeping.service';

@Module({
  imports: [AuditModule],
  controllers: [HousekeepingController, HousekeepingAssigneesController],
  providers: [HousekeepingService, LiveSessionPermissionsGuard],
  exports: [HousekeepingService],
})
export class HousekeepingModule {}
