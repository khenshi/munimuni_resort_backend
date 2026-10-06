import { Module } from '@nestjs/common';
import { CatalogCacheService } from './catalog-cache.service';
import { RedisCacheStore } from './redis-cache.store';

@Module({
  providers: [CatalogCacheService, RedisCacheStore],
  exports: [CatalogCacheService],
})
export class CatalogCacheModule {}
