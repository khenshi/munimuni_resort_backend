import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import {
  BookingExtrasController,
  PublicBookingExtrasController,
} from './booking-extras.controller';
import { BookingExtrasService } from './booking-extras.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [BookingExtrasController, PublicBookingExtrasController],
  providers: [BookingExtrasService],
  exports: [BookingExtrasService],
})
export class BookingExtrasModule {}
