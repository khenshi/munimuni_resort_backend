import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { Environment } from '../../config/environment.schema';
import { CatalogCacheService } from './catalog-cache.service';
import { RedisCacheStore } from './redis-cache.store';

const schema = z.object({ amount: z.string(), data: z.array(z.string()) });
const response = { amount: '250.00', data: [] as string[] };

function fixture(overrides: Partial<Environment> = {}) {
  const values = {
    CACHE_ENABLED: true,
    CACHE_MAX_PAYLOAD_BYTES: 1024,
    CACHE_MAX_IN_FLIGHT: 2,
    ...overrides,
  };
  const store = {
    ready: true,
    read: jest
      .fn()
      .mockResolvedValue({ generation: 'first', value: '', serverTime: 1000 }),
    write: jest.fn().mockResolvedValue(undefined),
    invalidate: jest.fn().mockResolvedValue(undefined),
  };
  const logger = { debug: jest.fn(), warn: jest.fn() };
  const service = new CatalogCacheService(
    store as unknown as RedisCacheStore,
    {
      getOrThrow: (key: keyof typeof values) => values[key],
    } as unknown as ConfigService<Environment, true>,
    logger as unknown as PinoLogger,
  );
  const loader = jest.fn().mockResolvedValue(response);
  return { store, service, logger, loader };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe('CatalogCacheService', () => {
  it('returns validated cached DTOs with decimal strings and no loader call', async () => {
    const { service, store, loader } = fixture();
    store.read.mockResolvedValue({
      generation: 'first',
      value: JSON.stringify(response),
      serverTime: 1000,
    });
    expect(
      await service.read('packages', [1, 20, null], schema, loader),
    ).toEqual(response);
    expect(loader).not.toHaveBeenCalled();
  });

  it('populates successful empty lists with an absolute 60-second deadline', async () => {
    const { service, store, loader } = fixture();
    const result = await service.read('packages', [1], schema, loader);
    expect(result).toEqual(response);
    expect(store.write).toHaveBeenCalledWith(
      'packages',
      expect.any(String),
      'first',
      JSON.stringify(response),
      61000,
    );
    result.data.push('caller edit');
    expect(response.data).toEqual([]);
  });

  it.each(['invalid JSON', JSON.stringify({ amount: 250, data: [] })])(
    'reloads malformed payload %s',
    async (value) => {
      const { service, store, loader } = fixture();
      store.read.mockResolvedValue({
        generation: 'first',
        value,
        serverTime: 1000,
      });
      expect(await service.read('packages', [], schema, loader)).toEqual(
        response,
      );
      expect(loader).toHaveBeenCalledTimes(1);
    },
  );

  it('bypasses disabled caching and disconnected Redis', async () => {
    for (const enabled of [false, true]) {
      const { service, store, loader } = fixture({ CACHE_ENABLED: enabled });
      store.ready = false;
      expect(await service.read('packages', [], schema, loader)).toEqual(
        response,
      );
      expect(store.read).not.toHaveBeenCalled();
    }
  });

  it('falls back after read and write failures without hiding loader failures', async () => {
    const { service, store, loader } = fixture();
    store.read.mockRejectedValueOnce(new Error('connection'));
    expect(await service.read('packages', [], schema, loader)).toEqual(
      response,
    );
    store.write.mockRejectedValueOnce(new Error('connection'));
    expect(await service.read('packages', [], schema, loader)).toEqual(
      response,
    );
    loader.mockRejectedValueOnce(new Error('database'));
    await expect(service.read('packages', [], schema, loader)).rejects.toThrow(
      'database',
    );
  });

  it('coalesces same-generation loads and returns independent values', async () => {
    const { service, loader } = fixture();
    const load = deferred<typeof response>();
    loader.mockReturnValue(load.promise);
    const first = service.read('packages', [], schema, loader);
    const second = service.read('packages', [], schema, loader);
    await Promise.resolve();
    expect(loader).toHaveBeenCalledTimes(1);
    load.resolve(response);
    const [a, b] = await Promise.all([first, second]);
    a.data.push('edit');
    expect(b.data).toEqual([]);
  });

  it('does not coalesce a post-invalidation read with an old loader', async () => {
    const { service, store } = fixture();
    const load = deferred<typeof response>();
    const oldRead = service.read('packages', [], schema, () => load.promise);
    await Promise.resolve();
    store.read.mockResolvedValue({
      generation: 'second',
      value: '',
      serverTime: 2000,
    });
    const fresh = { amount: '300.00', data: [] };
    expect(
      await service.read('packages', [], schema, () => Promise.resolve(fresh)),
    ).toEqual(fresh);
    load.resolve(response);
    await oldRead;
    expect(store.write.mock.calls.map((call: unknown[]) => call[2])).toEqual([
      'second',
      'first',
    ]);
  });

  it('bounds in-flight tracking and cleans up rejected loads', async () => {
    const { service, store } = fixture({ CACHE_MAX_IN_FLIGHT: 1 });
    const load = deferred<typeof response>();
    const first = service.read('packages', [1], schema, () => load.promise);
    const rejection = expect(first).rejects.toThrow('database');
    await Promise.resolve();
    expect(
      await service.read('packages', [2], schema, () =>
        Promise.resolve(response),
      ),
    ).toEqual(response);
    expect(store.write).not.toHaveBeenCalled();
    load.reject(new Error('database'));
    await rejection;
    await service.read('packages', [1], schema, () =>
      Promise.resolve(response),
    );
    expect(store.write).toHaveBeenCalledTimes(1);
  });

  it('does not cache oversized or invalid loader results', async () => {
    const { service, store } = fixture();
    await service.read('packages', [], schema, () =>
      Promise.resolve({
        amount: '1.00',
        data: ['x'.repeat(2000)],
      }),
    );
    await service.read('packages', [], z.object({ amount: z.number() }), () =>
      Promise.resolve({ amount: 'invalid' } as unknown as { amount: number }),
    );
    expect(store.write).not.toHaveBeenCalled();
  });

  it('invalidates only after commit and preserves committed results on cache failure', async () => {
    const { service, store } = fixture();
    const committed = deferred<string>();
    const result = service.afterCommit(
      ['packages', 'accommodations'],
      () => committed.promise,
    );
    expect(store.invalidate).not.toHaveBeenCalled();
    committed.resolve('saved');
    expect(await result).toBe('saved');
    expect(store.invalidate).toHaveBeenCalledWith([
      'packages',
      'accommodations',
    ]);
    store.invalidate.mockRejectedValue(new Error('cache'));
    expect(
      await service.afterCommit(['packages'], () => Promise.resolve('saved')),
    ).toBe('saved');
  });

  it('does not invalidate rolled-back writes or disabled caching', async () => {
    const { service, store } = fixture();
    await expect(
      service.afterCommit(['packages'], () =>
        Promise.reject(new Error('rollback')),
      ),
    ).rejects.toThrow('rollback');
    expect(store.invalidate).not.toHaveBeenCalled();
    const disabled = fixture({ CACHE_ENABLED: false });
    await disabled.service.afterCommit(['packages'], () =>
      Promise.resolve('saved'),
    );
    expect(disabled.store.invalidate).not.toHaveBeenCalled();
  });
});
