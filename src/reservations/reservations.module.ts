import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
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
  ],
  providers: [ReservationsService],
})
export class ReservationsModule {}
