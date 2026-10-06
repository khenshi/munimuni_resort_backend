import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { createClient } from 'redis';
import { randomUUID } from 'node:crypto';
import { Environment } from '../../config/environment.schema';

const readScript = `
local generation = redis.call('GET', KEYS[1])
if not generation then
  generation = ARGV[1]
  redis.call('SET', KEYS[1], generation)
end
local clock = redis.call('TIME')
local now = clock[1] * 1000 + math.floor(clock[2] / 1000)
local value = redis.call('GET', KEYS[1] .. ':' .. generation .. ':' .. ARGV[2])
return {generation, value or '', tostring(now)}
`;

const writeScript = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
local clock = redis.call('TIME')
local now = clock[1] * 1000 + math.floor(clock[2] / 1000)
local expires = tonumber(ARGV[4])
if expires <= now then return 0 end
local key = KEYS[1] .. ':' .. ARGV[1] .. ':' .. ARGV[2]
redis.call('SET', key, ARGV[3], 'PXAT', expires)
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now)
redis.call('ZADD', KEYS[2], expires, key)
local excess = redis.call('ZCARD', KEYS[2]) - tonumber(ARGV[5])
if excess > 0 then
  local removed = redis.call('ZPOPMIN', KEYS[2], excess)
  for i = 1, #removed, 2 do redis.call('DEL', removed[i]) end
end
redis.call('PEXPIRE', KEYS[2], 120000)
return 1
`;

export type CatalogFamily = 'packages' | 'accommodations' | 'extras';
export type CacheRead = {
  generation: string;
  value: string;
  serverTime: number;
};

@Injectable()
export class RedisCacheStore implements OnModuleInit, OnModuleDestroy {
  private client?: ReturnType<typeof createClient>;
  private readonly prefix: string;
  private lastWarning = 0;
  private reconnectTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly config: ConfigService<Environment, true>,
    private readonly logger: PinoLogger,
  ) {
    this.prefix = `catalog:{${config.getOrThrow('NODE_ENV', { infer: true })}:${config.getOrThrow('CACHE_NAMESPACE', { infer: true })}}:v1`;
  }

  onModuleInit(): void {
    if (
      !this.config.getOrThrow('CACHE_ENABLED', { infer: true }) ||
      this.client?.isOpen
    )
      return;
    this.client = createClient({
      url: this.config.getOrThrow('CACHE_REDIS_URL', { infer: true }),
      disableOfflineQueue: true,
      commandsQueueMaxLength: 100,
      socket: {
        connectTimeout: this.config.getOrThrow('CACHE_TIMEOUT_MS', {
          infer: true,
        }),
        reconnectStrategy: (retries) =>
          Math.min(250 * 2 ** Math.min(retries, 5), 5000),
      },
    });
    this.client.on('error', () => this.warn());
    void this.client.connect().catch(() => this.warn());
  }

  onModuleDestroy(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    if (this.client?.isOpen) this.client.destroy();
  }

  get ready(): boolean {
    return this.client?.isReady ?? false;
  }

  async read(family: CatalogFamily, digest: string): Promise<CacheRead> {
    const response = (await this.command((client) =>
      client.eval(readScript, {
        keys: [this.key(family)],
        arguments: [randomUUID(), digest],
      }),
    )) as [string, string, string];
    return {
      generation: response[0],
      value: response[1],
      serverTime: Number(response[2]),
    };
  }

  async write(
    family: CatalogFamily,
    digest: string,
    generation: string,
    value: string,
    expiresAt: number,
  ): Promise<void> {
    await this.command((client) =>
      client.eval(writeScript, {
        keys: [this.key(family), `${this.prefix}:entries`],
        arguments: [
          generation,
          digest,
          value,
          String(expiresAt),
          String(this.config.getOrThrow('CACHE_MAX_ENTRIES', { infer: true })),
        ],
      }),
    );
  }

  async invalidate(families: readonly CatalogFamily[]): Promise<void> {
    await this.command((client) =>
      client.mSet(families.map((family) => [this.key(family), randomUUID()])),
    );
  }

  private key(family: CatalogFamily): string {
    return `${this.prefix}:${family}`;
  }

  private async command<T>(
    work: (client: ReturnType<typeof createClient>) => Promise<T>,
  ): Promise<T> {
    const client = this.client;
    if (!client?.isReady) throw new Error('Cache unavailable');
    const timeout = this.config.getOrThrow('CACHE_TIMEOUT_MS', { infer: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        if (this.client === client && client.isOpen) {
          client.destroy();
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = undefined;
            this.onModuleInit();
          }, 250);
          this.reconnectTimer.unref();
        }
        reject(new Error('Cache command timed out'));
      }, timeout);
    });
    try {
      return await Promise.race([
        work(client.withAbortSignal(AbortSignal.timeout(timeout))),
        deadline,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private warn(): void {
    if (Date.now() - this.lastWarning < 30_000) return;
    this.lastWarning = Date.now();
    this.logger.warn({ event: 'catalog_cache_connection_error' });
  }
}
