import { Module } from '@nestjs/common';
import { PublicReservationAvailabilityController } from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({
  controllers: [PublicReservationAvailabilityController],
  providers: [ReservationsService],
})
export class ReservationsModule {}
