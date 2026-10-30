import { PackagesModule } from '../packages/packages.module';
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
import { ReservationConfirmationService } from './reservation-confirmation.service';
import { SettingsModule } from '../settings/settings.module';
import { HousekeepingModule } from '../housekeeping/housekeeping.module';
import { UnifiedBookingsController } from './unified-bookings.controller';
import { UnifiedBookingsService } from './unified-bookings.service';
import { VouchersModule } from '../vouchers/vouchers.module';
import { BookingChangeExpiryWorker } from '../booking-management/booking-change-expiry-worker';

@Module({
  imports: [
    PackagesModule,
    AuditModule,
    GuestsModule,
    SettingsModule,
    HousekeepingModule,
    MediaModule,
    VouchersModule,
  ],
  controllers: [
    PublicBookingManagementController,
    BookingRequestsController,
    StaffBookingChangesController,
    WalkInsController,
    PublicReservationAvailabilityController,
    PublicReservationsController,
    ReservationManagementController,
    UnifiedBookingsController,
    ReservationStaysController,
  ],
  providers: [
    BookingManagementService,
    WalkInsService,
    ReservationsService,
    ReservationManagementService,
    ReservationStaysService,
    ReservationConfirmationService,
    UnifiedBookingsService,
    BookingChangeExpiryWorker,
  ],
  exports: [
    BookingManagementService,
    ReservationsService,
    ReservationManagementService,
  ],
})
export class ReservationsModule {}
