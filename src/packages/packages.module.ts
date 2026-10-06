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

@Module({
  imports: [CatalogCacheModule, AuthModule, AuditModule, MediaModule],
  controllers: [
    PackagesController,
    PublicPackagesController,
    PackageImagesController,
  ],
  providers: [PackagesService, PackageImagesService],
})
export class PackagesModule {}
