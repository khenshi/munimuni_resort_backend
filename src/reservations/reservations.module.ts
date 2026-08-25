import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ReservationManagementController } from './reservation-management.controller';
import { ReservationManagementService } from './reservation-management.service';
import {
  PublicReservationAvailabilityController,
  PublicReservationsController,
} from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({
  imports: [AuditModule],
  controllers: [
    PublicReservationAvailabilityController,
    PublicReservationsController,
    ReservationManagementController,
  ],
  providers: [ReservationsService, ReservationManagementService],
})
export class ReservationsModule {}
