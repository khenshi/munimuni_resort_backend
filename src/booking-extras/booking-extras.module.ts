import { CatalogCacheModule } from '../common/cache/catalog-cache.module';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import {
  BookingExtrasController,
  PublicBookingExtrasController,
} from './booking-extras.controller';
import { BookingExtrasService } from './booking-extras.service';

@Module({
  imports: [CatalogCacheModule, AuthModule, AuditModule],
  controllers: [BookingExtrasController, PublicBookingExtrasController],
  providers: [BookingExtrasService],
  exports: [BookingExtrasService],
})
export class BookingExtrasModule {}
