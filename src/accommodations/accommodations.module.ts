import { CatalogCacheModule } from '../common/cache/catalog-cache.module';
import { UnitDeactivationController } from './unit-deactivation.controller';
import { UnitDeactivationService } from './unit-deactivation.service';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { MediaModule } from '../media/media.module';
import { AccommodationTypeImagesController } from './accommodation-type-images.controller';
import { AccommodationTypeImagesService } from './accommodation-type-images.service';
import {
  AccommodationTypesController,
  AccommodationUnitsController,
  AmenitiesController,
  PublicAccommodationTypesController,
} from './accommodations.controller';
import { AccommodationsService } from './accommodations.service';

@Module({
  imports: [CatalogCacheModule, AuthModule, AuditModule, MediaModule],
  controllers: [
    UnitDeactivationController,
    AccommodationTypeImagesController,
    AccommodationTypesController,
    AccommodationUnitsController,
    AmenitiesController,
    PublicAccommodationTypesController,
  ],
  providers: [
    AccommodationsService,
    AccommodationTypeImagesService,
    UnitDeactivationService,
  ],
})
export class AccommodationsModule {}
