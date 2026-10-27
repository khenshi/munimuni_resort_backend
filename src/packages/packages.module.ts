import { CatalogCacheModule } from '../common/cache/catalog-cache.module';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { MediaModule } from '../media/media.module';
import { PackageImagesController } from './package-images.controller';
import { PackageImagesService } from './package-images.service';
import {
  PackagesController,
  PublicPackagesController,
} from './packages.controller';
import { PackagesService } from './packages.service';
import { PackagePriceRulesController } from './package-price-rules.controller';
import { PackagePriceRulesService } from './package-price-rules.service';
import { PackageRateResolver } from './package-rate-resolver';

@Module({
  imports: [CatalogCacheModule, AuthModule, AuditModule, MediaModule],
  controllers: [
    PackagesController,
    PublicPackagesController,
    PackageImagesController,
    PackagePriceRulesController,
  ],
  providers: [
    PackagesService,
    PackageImagesService,
    PackagePriceRulesService,
    PackageRateResolver,
  ],
  exports: [PackageRateResolver],
})
export class PackagesModule {}
