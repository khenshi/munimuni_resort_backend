import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import {
  AccommodationTypesController,
  AccommodationUnitsController,
  AmenitiesController,
  PublicAccommodationTypesController,
} from './accommodations.controller';
import { AccommodationsService } from './accommodations.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [
    AccommodationTypesController,
    AccommodationUnitsController,
    AmenitiesController,
    PublicAccommodationTypesController,
  ],
  providers: [AccommodationsService],
})
export class AccommodationsModule {}
