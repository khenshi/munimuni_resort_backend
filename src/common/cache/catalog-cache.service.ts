import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { Environment } from '../../config/environment.schema';
import { CatalogFamily, RedisCacheStore } from './redis-cache.store';

@Injectable()
export class CatalogCacheService {
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly store: RedisCacheStore,
    private readonly config: ConfigService<Environment, true>,
    private readonly logger: PinoLogger,
  ) {}

  async read<T>(
    family: CatalogFamily,
    inputs: readonly (string | number | null)[],
    schema: z.ZodType<T>,
    loader: () => Promise<T>,
  ): Promise<T> {
    const started = performance.now();
    if (
      !this.config.getOrThrow('CACHE_ENABLED', { infer: true }) ||
      !this.store.ready
    ) {
      this.event(family, 'bypass', started);
      return loader();
    }
    const digest = createHash('sha256')
      .update(JSON.stringify(inputs))
      .digest('hex');
    let snapshot;
    try {
      snapshot = await this.store.read(family, digest);
      if (snapshot.value) {
        if (
          Buffer.byteLength(snapshot.value) <=
          this.config.getOrThrow('CACHE_MAX_PAYLOAD_BYTES', { infer: true })
        ) {
          let decoded: unknown;
          try {
            decoded = JSON.parse(snapshot.value) as unknown;
          } catch {
            decoded = undefined;
          }
          const result = schema.safeParse(decoded);
          if (result.success) {
            this.event(family, 'hit', started);
            return result.data;
          }
        }
        this.event(family, 'invalid_payload', started);
      }
    } catch {
      this.event(family, 'error', started);
      return loader();
    }
    const key = `${family}:${snapshot.generation}:${digest}`;
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      this.event(family, 'coalesced', started);
      return structuredClone(await existing);
    }
    if (
      this.inFlight.size >=
      this.config.getOrThrow('CACHE_MAX_IN_FLIGHT', { infer: true })
    ) {
      this.event(family, 'bypass', started);
      return loader();
    }
    this.event(family, 'miss', started);
    const pending = (async () => {
      const loaderStarted = performance.now();
      const result = await loader();
      this.event(family, 'loaded', loaderStarted);
      try {
        const parsed = schema.safeParse(result);
        if (parsed.success) {
          const value = JSON.stringify(parsed.data);
          if (
            Buffer.byteLength(value) <=
            this.config.getOrThrow('CACHE_MAX_PAYLOAD_BYTES', { infer: true })
          ) {
            await this.store.write(
              family,
              digest,
              snapshot.generation,
              value,
              snapshot.serverTime + 60_000,
            );
          } else this.event(family, 'oversized', started);
        } else this.event(family, 'invalid_source', started);
      } catch {
        this.event(family, 'error', started);
      }
      return result;
    })();
    this.inFlight.set(key, pending);
    try {
      return structuredClone(await pending);
    } finally {
      this.inFlight.delete(key);
    }
  }

  async afterCommit<T>(
    families: readonly CatalogFamily[],
    work: () => Promise<T>,
  ): Promise<T> {
    const result = await work();
    if (!this.config.getOrThrow('CACHE_ENABLED', { infer: true }))
      return result;
    const started = performance.now();
    try {
      await this.store.invalidate(families);
      for (const family of families) this.event(family, 'invalidated', started);
    } catch {
      for (const family of families) {
        this.logger.warn({
          event: 'catalog_cache_invalidation_failed',
          family,
        });
      }
    }
    return result;
  }

  private event(family: CatalogFamily, outcome: string, started: number): void {
    this.logger.debug({
      event: 'catalog_cache',
      family,
      outcome,
      durationMs: performance.now() - started,
    });
  }
}
