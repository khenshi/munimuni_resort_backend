import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from 'redis';

const require = createRequire(import.meta.url);
const {
  RedisCacheStore,
} = require('../dist/common/cache/redis-cache.store.js');
const {
  CatalogCacheService,
} = require('../dist/common/cache/catalog-cache.service.js');
const { validateEnvironment } = require('../dist/config/environment.schema.js');
const { PackagesService } = require('../dist/packages/packages.service.js');
const {
  AccommodationsService,
} = require('../dist/accommodations/accommodations.service.js');
const {
  BookingExtrasService,
} = require('../dist/booking-extras/booking-extras.service.js');
const {
  PackageImagesService,
} = require('../dist/packages/package-images.service.js');
const {
  AccommodationTypeImagesService,
} = require('../dist/accommodations/accommodation-type-images.service.js');
const {
  UnitDeactivationService,
} = require('../dist/accommodations/unit-deactivation.service.js');
const { PrismaClient } = require('../dist/generated/prisma/client.js');
const {
  PublicPackageListResponseDto,
} = require('../dist/packages/dto/packages.dto.js');
const { z } = require('zod');

function docker(args) {
  const result = spawnSync('docker', args, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function testPort(container, port) {
  assert.equal(
    docker([
      'inspect',
      '--format',
      '{{ index .Config.Labels "codex.catalog-cache-test" }}',
      container,
    ]),
    'true',
  );
  const address = docker(['port', container, `${port}/tcp`]);
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  return address;
}
const redisUrl = `redis://${testPort(process.env.CACHE_TEST_REDIS_CONTAINER ?? 'munimuni-catalog-cache-test-20261006', 6379)}`;
const namespace = `test${randomUUID().replaceAll('-', '')}`;
const values = validateEnvironment({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgresql://test:test@localhost/test',
  CLOUDINARY_CLOUD_NAME: 'test',
  CLOUDINARY_API_KEY: 'test',
  CLOUDINARY_API_SECRET: 'test',
  JWT_ACCESS_SECRET: 'test-only-access-secret-with-32-characters',
  JWT_REFRESH_SECRET: 'test-only-refresh-secret-with-32-characters',
  CACHE_ENABLED: 'true',
  CACHE_REDIS_URL: redisUrl,
  CACHE_NAMESPACE: namespace,
  CACHE_MAX_ENTRIES: 10,
});
const config = { getOrThrow: (key) => values[key] };
const logger = { debug() {}, warn() {}, error() {} };
const prefix = `catalog:{test:${namespace}}:v1`;
const audit = { record: () => Promise.resolve() };
const actor = {
  sub: randomUUID(),
  sid: randomUUID(),
  type: 'access',
  role: 'ADMIN',
  permissions: [],
  mustChangePassword: false,
};
const context = {};

async function ready(store) {
  for (let i = 0; i < 100 && !store.ready; i++) await delay(20);
  assert.equal(store.ready, true, 'Redis connection should become ready');
}

function createCache() {
  const store = new RedisCacheStore(config, logger);
  store.onModuleInit();
  return { store, cache: new CatalogCacheService(store, config, logger) };
}

test('real Redis cache lifecycle and catalog database integration', async (t) => {
  const first = createCache(),
    second = createCache();
  const observer = createClient({ url: redisUrl });
  observer.on('error', () => {});
  t.after(() => {
    first.store.onModuleDestroy();
    second.store.onModuleDestroy();
    if (observer.isOpen) observer.destroy();
  });
  await Promise.all([
    ready(first.store),
    ready(second.store),
    observer.connect(),
  ]);
  const schema = z.object({ amount: z.string() });
  const digest = createHash('sha256')
    .update(JSON.stringify(['redis-test']))
    .digest('hex');

  await t.test(
    'two independent instances share hits and post-commit invalidation',
    async () => {
      let calls = 0;
      const load = () => {
        calls++;
        return Promise.resolve({ amount: '250.00' });
      };
      await first.cache.read('packages', ['redis-test'], schema, load);
      await second.cache.read('packages', ['redis-test'], schema, load);
      assert.equal(calls, 1);
      const ttl = await observer.pTTL(
        `${prefix}:packages:${(await first.store.read('packages', digest)).generation}:${digest}`,
      );
      assert.ok(ttl > 0 && ttl <= 60000);
      await second.cache.afterCommit(['packages'], () => Promise.resolve());
      await first.cache.read('packages', ['redis-test'], schema, load);
      assert.equal(calls, 2);
    },
  );

  await t.test(
    'generation invalidation and eviction cannot revive late writes',
    async () => {
      const old = await first.store.read('packages', digest);
      await second.store.invalidate(['packages']);
      await first.store.write(
        'packages',
        digest,
        old.generation,
        '{"amount":"old"}',
        old.serverTime + 60000,
      );
      assert.equal((await second.store.read('packages', digest)).value, '');
      const current = await first.store.read('packages', digest);
      await observer.del(`${prefix}:packages`);
      const renewed = await second.store.read('packages', digest);
      assert.notEqual(renewed.generation, current.generation);
      await first.store.write(
        'packages',
        digest,
        current.generation,
        '{"amount":"old"}',
        current.serverTime + 60000,
      );
      assert.equal((await second.store.read('packages', digest)).value, '');
    },
  );

  await t.test(
    'absolute expiry rejects delayed writes and expires entries',
    async () => {
      const snapshot = await first.store.read('extras', digest);
      await first.store.write(
        'extras',
        digest,
        snapshot.generation,
        '{"amount":"old"}',
        snapshot.serverTime - 1,
      );
      assert.equal((await first.store.read('extras', digest)).value, '');
      await first.store.write(
        'extras',
        digest,
        snapshot.generation,
        '{"amount":"short"}',
        snapshot.serverTime + 100,
      );
      await delay(150);
      assert.equal((await first.store.read('extras', digest)).value, '');
    },
  );

  await t.test(
    'malformed entries reload and configured capacity evicts entries',
    async () => {
      let calls = 0;
      const load = () => {
        calls++;
        return Promise.resolve({ amount: '250.00' });
      };
      const snapshot = await first.store.read('packages', digest);
      await first.store.write(
        'packages',
        digest,
        snapshot.generation,
        'bad json',
        snapshot.serverTime + 60000,
      );
      assert.deepEqual(
        await first.cache.read('packages', ['redis-test'], schema, load),
        { amount: '250.00' },
      );
      assert.equal(calls, 1);
      for (let i = 0; i < 30; i++)
        await first.cache.read('extras', [i], schema, load);
      assert.ok(
        (await observer.zCard(`${prefix}:entries`)) <= values.CACHE_MAX_ENTRIES,
      );
      const keys = await observer.keys(`${prefix}:*`);
      assert.ok(keys.length <= values.CACHE_MAX_ENTRIES + 4);
    },
  );

  await t.test(
    'timeouts bypass Redis and reconnection resumes caching',
    async () => {
      await observer.sendCommand(['CLIENT', 'PAUSE', '450', 'ALL']);
      const started = performance.now();
      assert.deepEqual(
        await first.cache.read('extras', ['timeout'], schema, () =>
          Promise.resolve({ amount: 'fallback' }),
        ),
        { amount: 'fallback' },
      );
      assert.ok(
        performance.now() - started < 400,
        'cache command must time out before the Redis pause ends',
      );
      await delay(500);
      first.store.onModuleDestroy();
      assert.deepEqual(
        await first.cache.read('extras', ['offline'], schema, () =>
          Promise.resolve({ amount: 'fallback' }),
        ),
        { amount: 'fallback' },
      );
      first.store.onModuleInit();
      await ready(first.store);
      await first.cache.read('extras', ['reconnected'], schema, () =>
        Promise.resolve({ amount: 'fresh' }),
      );
      assert.deepEqual(
        await second.cache.read('extras', ['reconnected'], schema, () =>
          Promise.reject(new Error('must hit')),
        ),
        { amount: 'fresh' },
      );
    },
  );

  const adapterPath = process.env.CACHE_TEST_PG_ADAPTER_PATH;
  assert.ok(
    adapterPath,
    'Set CACHE_TEST_PG_ADAPTER_PATH to a temporary installation of @prisma/adapter-pg matching Prisma',
  );
  const { PrismaPg } = require(adapterPath);
  const pgContainer =
    process.env.CACHE_TEST_PG_CONTAINER ??
    'munimuni-catalog-postgres-test-20261006';
  const pgAddress = testPort(pgContainer, 5432);
  const databaseUrl = `postgresql://postgres:catalog-test-only@${pgAddress}/catalog_test`;
  const migration = spawnSync(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    {
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        DIRECT_URL: databaseUrl,
      },
      encoding: 'utf8',
    },
  );
  assert.equal(migration.status, 0, migration.stderr);
  let queries = 0;
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
    log: [{ emit: 'event', level: 'query' }],
  });
  prisma.$on('query', () => queries++);
  t.after(() => prisma.$disconnect());
  assert.equal(await prisma.reservation.count(), 0);
  await prisma.package.deleteMany();
  await prisma.bookingExtra.deleteMany();
  await prisma.accommodationUnit.deleteMany();
  await prisma.accommodationType.deleteMany();
  await prisma.amenity.deleteMany();
  const packages = new PackagesService(prisma, audit, first.cache);
  const accommodations = new AccommodationsService(prisma, audit, first.cache);
  const extras = new BookingExtrasService(prisma, audit, first.cache);
  const otherPackages = new PackagesService(prisma, audit, second.cache);
  const uncached = new PackagesService(
    prisma,
    audit,
    new CatalogCacheService(
      first.store,
      { getOrThrow: (key) => (key === 'CACHE_ENABLED' ? false : values[key]) },
      logger,
    ),
  );
  const type = await prisma.accommodationType.create({
    data: {
      name: `Catalog ${namespace}`,
      status: 'ACTIVE',
      maxGuests: 4,
      units: {
        create: [
          { code: `A-${namespace}`, name: 'Unit A' },
          { code: `B-${namespace}`, name: 'Unit B' },
        ],
      },
      amenities: {
        create: { amenity: { create: { name: `Amenity ${namespace}` } } },
      },
    },
    include: { units: true, amenities: true },
  });
  const overnight = await prisma.package.create({
    data: {
      name: `Overnight ${namespace}`,
      slug: `overnight-${namespace}`,
      type: 'OVERNIGHT',
      pricingMode: 'FIXED',
      basePrice: '2500.00',
      weekdayPricePerGuest: null,
      weekendPricePerGuest: null,
      includedGuests: null,
      maxGuests: 4,
      status: 'ACTIVE',
      requirements: { create: { accommodationTypeId: type.id, quantity: 1 } },
    },
  });
  for (let i = 0; i < 20; i++)
    await prisma.package.create({
      data: {
        name: `Day tour ${namespace} ${i}`,
        slug: `day-${namespace}-${i}`,
        type: 'DAY_TOUR',
        pricingMode: 'PER_PERSON',
        weekdayPricePerGuest: '250.00',
        weekendPricePerGuest: '300.00',
        status: 'ACTIVE',
      },
    });
  const extra = await prisma.bookingExtra.create({
    data: {
      name: `Extra ${namespace}`,
      slug: `extra-${namespace}`,
      status: 'ACTIVE',
      applicablePackageTypes: ['DAY_TOUR'],
      pricingMode: 'FLAT',
      price: '50.00',
    },
  });
  const listQuery = { page: 1, limit: 20 };

  await t.test(
    'real catalog reads preserve DTOs and warm reads execute zero SQL',
    async () => {
      await first.store.invalidate(['packages', 'accommodations', 'extras']);
      const list = await packages.findPublic(listQuery);
      PublicPackageListResponseDto.schema.parse(list);
      await packages.findPublicBySlug(overnight.slug);
      await accommodations.listPublicTypes();
      await extras.findPublic('DAY_TOUR');
      const before = queries;
      assert.deepEqual(await otherPackages.findPublic(listQuery), list);
      assert.equal(
        (await packages.findPublicBySlug(overnight.slug)).basePrice,
        '2500.00',
      );
      await accommodations.listPublicTypes();
      await extras.findPublic('DAY_TOUR');
      assert.equal(queries, before);
    },
  );

  await t.test(
    'service mutations invalidate nested packages, amenities, unit visibility and extras',
    async () => {
      await accommodations.updateType(
        actor,
        type.id,
        { name: 'Updated catalog type' },
        context,
      );
      assert.equal(
        (await otherPackages.findPublicBySlug(overnight.slug)).requirements[0]
          .accommodationType.name,
        'Updated catalog type',
      );
      await accommodations.listPublicTypes();
      await accommodations.updateAmenity(
        actor,
        type.amenities[0].amenityId,
        { name: 'Updated amenity' },
        context,
      );
      assert.equal(
        (await accommodations.listPublicTypes()).data.find(
          (row) => row.id === type.id,
        ).amenities[0].name,
        'Updated amenity',
      );
      const generated = await accommodations.createUnit(
        actor,
        {
          accommodationTypeId: type.id,
          code: `C-${namespace}`,
          name: 'Unit C',
          status: 'ACTIVE',
        },
        context,
      );
      assert.equal(
        (await accommodations.listPublicTypes()).data.find(
          (row) => row.id === type.id,
        ).activeUnitCount,
        3,
      );
      await accommodations.updateUnit(
        actor,
        generated.id,
        { status: 'INACTIVE' },
        context,
      );
      assert.equal(
        (await accommodations.listPublicTypes()).data.find(
          (row) => row.id === type.id,
        ).activeUnitCount,
        2,
      );
      await accommodations.deleteUnit(actor, generated.id, context);
      assert.equal(
        (await accommodations.listPublicTypes()).data.find(
          (row) => row.id === type.id,
        ).unitCount,
        2,
      );
      const deactivation = new UnitDeactivationService(
        prisma,
        audit,
        first.cache,
      );
      const preview = await deactivation.preview(type.units[0].id);
      await deactivation.confirm(
        actor,
        type.units[0].id,
        { previewToken: preview.previewToken, replacements: [] },
        context,
      );
      assert.equal(
        (await accommodations.listPublicTypes()).data.find(
          (row) => row.id === type.id,
        ).activeUnitCount,
        1,
      );
      await extras.update(
        actor,
        extra.id,
        { applicablePackageTypes: ['OVERNIGHT'] },
        context,
      );
      assert.equal((await extras.findPublic('DAY_TOUR')).data.length, 0);
      assert.equal((await extras.findPublic('OVERNIGHT')).data.length, 1);
      await packages.update(
        actor,
        overnight.id,
        { slug: `renamed-${namespace}`, basePrice: '2600.00' },
        context,
      );
      await assert.rejects(
        otherPackages.findPublicBySlug(overnight.slug),
        /Package not found/,
      );
      assert.equal(
        (await otherPackages.findPublicBySlug(`renamed-${namespace}`))
          .basePrice,
        '2600.00',
      );
    },
  );

  await t.test(
    'gallery upload, edit, reorder and delete refresh package and accommodation DTOs',
    async () => {
      const media = {
        uploadImage: () =>
          Promise.resolve({
            providerAssetId: randomUUID(),
            publicId: randomUUID(),
            secureUrl: 'https://example.com/catalog.jpg',
            format: 'jpg',
            mimeType: 'image/jpeg',
            width: 100,
            height: 100,
            sizeBytes: 100,
          }),
        deleteImage: () => Promise.resolve({ deleted: true }),
      };
      const packageImages = new PackageImagesService(
        prisma,
        media,
        audit,
        logger,
        first.cache,
      );
      const typeImages = new AccommodationTypeImagesService(
        prisma,
        media,
        audit,
        logger,
        first.cache,
      );
      for (const [images, id, read] of [
        [
          packageImages,
          overnight.id,
          () => otherPackages.findPublicBySlug(`renamed-${namespace}`),
        ],
        [
          typeImages,
          type.id,
          () => otherPackages.findPublicBySlug(`renamed-${namespace}`),
        ],
      ]) {
        const gallery = (dto) =>
          images === packageImages
            ? dto.images
            : dto.requirements[0].accommodationType.images;
        await read();
        const image = await images.upload(actor, id, undefined, {}, context);
        assert.equal(gallery(await read()).length, 1);
        await images.update(
          actor,
          id,
          image.id,
          { altText: 'Changed caption' },
          context,
        );
        assert.equal(gallery(await read())[0].altText, 'Changed caption');
        await images.reorder(actor, id, { imageIds: [image.id] }, context);
        assert.equal(gallery(await read())[0].position, 0);
        await images.delete(actor, id, image.id, context);
        assert.equal(gallery(await read()).length, 0);
      }
    },
  );

  await t.test(
    'catalog creation, generated units and status edits invalidate warm responses',
    async () => {
      await packages.findPublic(listQuery);
      const created = await packages.create(
        actor,
        {
          name: `Created ${namespace}`,
          slug: `created-${namespace}`,
          type: 'DAY_TOUR',
          pricingMode: 'PER_PERSON',
          weekdayPricePerGuest: '250.00',
          weekendPricePerGuest: '300.00',
          status: 'ACTIVE',
          requirements: [],
          inclusions: [],
        },
        context,
      );
      assert.equal(
        (await otherPackages.findPublicBySlug(created.slug)).id,
        created.id,
      );
      await accommodations.listPublicTypes();
      const generated = await accommodations.createType(
        actor,
        {
          name: `Generated ${namespace}`,
          status: 'ACTIVE',
          maxGuests: 2,
          amenityIds: [],
          unitGeneration: { count: 2, codePrefix: `G-${namespace}` },
        },
        context,
      );
      assert.equal(
        (await accommodations.listPublicTypes()).data.find(
          (row) => row.id === generated.id,
        ).activeUnitCount,
        2,
      );
      await accommodations.updateType(
        actor,
        generated.id,
        { unitProvisioning: { targetCount: 3, codePrefix: `G-${namespace}` } },
        context,
      );
      assert.equal(
        (await accommodations.listPublicTypes()).data.find(
          (row) => row.id === generated.id,
        ).activeUnitCount,
        3,
      );
      await accommodations.updateType(
        actor,
        generated.id,
        { status: 'INACTIVE' },
        context,
      );
      assert.equal(
        (await accommodations.listPublicTypes()).data.some(
          (row) => row.id === generated.id,
        ),
        false,
      );
      await extras.findPublic('DAY_TOUR');
      const createdExtra = await extras.create(
        actor,
        {
          name: `Created extra ${namespace}`,
          slug: `created-extra-${namespace}`,
          applicablePackageTypes: ['DAY_TOUR'],
          status: 'ACTIVE',
          pricingMode: 'FLAT',
          price: '20.00',
          effect: 'NONE',
        },
        context,
      );
      assert.equal(
        (await extras.findPublic('DAY_TOUR')).data.some(
          (row) => row.id === createdExtra.id,
        ),
        true,
      );
      await extras.update(
        actor,
        createdExtra.id,
        { status: 'INACTIVE' },
        context,
      );
      assert.equal(
        (await extras.findPublic('DAY_TOUR')).data.some(
          (row) => row.id === createdExtra.id,
        ),
        false,
      );
    },
  );

  await t.test(
    'rolled-back database mutations retain cached catalog data',
    async () => {
      const slug = `renamed-${namespace}`;
      await otherPackages.findPublicBySlug(slug);
      await assert.rejects(
        first.cache.afterCommit(['packages'], () =>
          prisma.$transaction(async (tx) => {
            await tx.package.update({
              where: { id: overnight.id },
              data: { basePrice: '9999.00' },
            });
            throw new Error('rollback');
          }),
        ),
        /rollback/,
      );
      assert.equal(
        (await otherPackages.findPublicBySlug(slug)).basePrice,
        '2600.00',
      );
      assert.equal(
        (
          await prisma.package.findUniqueOrThrow({
            where: { id: overnight.id },
          })
        ).basePrice.toFixed(2),
        '2600.00',
      );
    },
  );

  await t.test(
    'controlled baseline reports uncached, cold and warm service latency and SQL calls',
    async () => {
      const report = {};
      for (const mode of ['uncached', 'cold', 'warm']) {
        const times = [];
        await first.store.invalidate(['packages']);
        if (mode === 'warm') await packages.findPublic(listQuery);
        const before = queries;
        for (let i = 0; i < 30; i++) {
          if (mode === 'cold') await first.store.invalidate(['packages']);
          const start = performance.now();
          await (mode === 'uncached' ? uncached : packages).findPublic(
            listQuery,
          );
          times.push(performance.now() - start);
        }
        times.sort((a, b) => a - b);
        report[mode] = {
          p50Ms: Number(times[15].toFixed(2)),
          p95Ms: Number(times[28].toFixed(2)),
          sqlCalls: queries - before,
        };
      }
      assert.equal(report.warm.sqlCalls, 0);
      assert.ok(report.uncached.sqlCalls > 0);
      console.log(
        'Disposable PostgreSQL/Redis service benchmark:',
        JSON.stringify(report),
      );
    },
  );
  await t.test(
    'warm public HTTP reads retain serialization, throttling and protected guards',
    async () => {
      const { Test } = require('@nestjs/testing');
      const { ConfigService } = require('@nestjs/config');
      const { AppModule } = require('../dist/app.module.js');
      const { configureApp } = require('../dist/app.setup.js');
      const { PrismaService } = require('../dist/prisma/prisma.service.js');
      const { AuditService } = require('../dist/audit/audit.service.js');
      const {
        AuthSessionService,
      } = require('../dist/auth/services/auth-session.service.js');
      const {
        TokenService,
      } = require('../dist/auth/services/token.service.js');
      const request = require('supertest');
      const httpValues = {
        ...values,
        DATABASE_URL: databaseUrl,
        THROTTLE_LIMIT: 4,
      };
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(ConfigService)
        .useValue({
          get: (key) => httpValues[key],
          getOrThrow: (key) => httpValues[key],
        })
        .overrideProvider(PrismaService)
        .useValue(prisma)
        .overrideProvider(AuditService)
        .useValue(audit)
        .overrideProvider(AuthSessionService)
        .useValue({ validate: () => Promise.resolve() })
        .compile();
      const app = module.createNestApplication();
      t.after(() => app.close());
      configureApp(app, app.get(ConfigService));
      await app.init();
      await ready(app.get(RedisCacheStore));
      const server = app.getHttpServer();
      await packages.findPublic(listQuery);
      const before = queries;
      for (let i = 0; i < 4; i++) {
        const result = await request(server)
          .get('/api/v1/public/packages')
          .expect(200);
        PublicPackageListResponseDto.schema.parse(result.body);
      }
      assert.equal(queries, before);
      await request(server).get('/api/v1/public/packages').expect(429);
      await request(server).get('/api/v1/packages').expect(401);
      const token = await app.get(TokenService).signAccessToken(actor);
      await request(server)
        .get('/api/v1/packages')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
      app.get(RedisCacheStore).onModuleDestroy();
      await request(server).get('/api/v1/health/ready').expect(200);
      await request(server)
        .get('/api/v1/public/accommodation-types')
        .expect(200);
    },
  );
});
