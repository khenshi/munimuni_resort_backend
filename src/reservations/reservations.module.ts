import { BookingManagementService } from '../booking-management/booking-management.service';
import {
  PublicBookingManagementController,
  BookingRequestsController,
  StaffBookingChangesController,
} from '../booking-management/booking-management.controller';
import { MediaModule } from '../media/media.module';
import { WalkInsController } from './walk-ins.controller';
import { WalkInsService } from './walk-ins.service';
import { ReservationStaysController } from './reservation-stays.controller';
import { ReservationStaysService } from './reservation-stays.service';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { GuestsModule } from '../guests/guests.module';
import { ReservationManagementController } from './reservation-management.controller';
import { ReservationManagementService } from './reservation-management.service';
import {
  PublicReservationAvailabilityController,
  PublicReservationsController,
} from './reservations.controller';
import { ReservationsService } from './reservations.service';
import { ReservationExpirationService } from './reservation-expiration.service';
import { ReservationConfirmationService } from './reservation-confirmation.service';
import { SettingsModule } from '../settings/settings.module';
import { HousekeepingModule } from '../housekeeping/housekeeping.module';

@Module({
  imports: [
    AuditModule,
    GuestsModule,
    SettingsModule,
    HousekeepingModule,
    MediaModule,
  ],
  controllers: [
    PublicBookingManagementController,
    BookingRequestsController,
    StaffBookingChangesController,
    WalkInsController,
    PublicReservationAvailabilityController,
    PublicReservationsController,
    ReservationManagementController,
    ReservationStaysController,
  ],
  providers: [
    BookingManagementService,
    WalkInsService,
    ReservationsService,
    ReservationManagementService,
    ReservationStaysService,
    ReservationExpirationService,
    ReservationConfirmationService,
  ],
  exports: [
    BookingManagementService,
    ReservationConfirmationService,
    ReservationsService,
    ReservationExpirationService,
  ],
})
export class ReservationsModule {}
