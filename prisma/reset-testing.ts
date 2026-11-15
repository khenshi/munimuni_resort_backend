import 'dotenv/config';
import { HousekeepingInventoryService } from '../src/housekeeping-inventory/housekeeping-inventory.service';
import { AuditService } from '../src/audit/audit.service';
import { createDatabaseAdapter } from '../src/prisma/database-adapter';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const schema = readFileSync(join(__dirname, 'schema.prisma'), 'utf8');
const enums = new Map(
  [...schema.matchAll(/enum (\w+) \{([^}]+)\}/g)].map((match) => [
    match[1],
    match[2].trim().split(/\s+/),
  ]),
);
const models = [...schema.matchAll(/model (\w+) \{([^}]+)\}/g)].map(
  (match) => ({
    name: match[1],
    dbName: /@@map\("([^"]+)"\)/.exec(match[2])?.[1] ?? match[1],
    fields: [
      ...match[2].matchAll(/^\s*(\w+)\s+(\w+)(\??(?:\[\])?)[^\n]*/gm),
    ].map((field) => ({
      name: field[1],
      type: field[2],
      isList: field[3].includes('[]'),
      dbName: /@map\("([^"]+)"\)/.exec(field[0])?.[1] ?? field[1],
    })),
  }),
);

const STRING_STATUS_COVERAGE = [
  {
    model: 'StaffProfile',
    table: 'staff_profiles',
    column: 'status',
    values: ['ACTIVE', 'ENDED'],
  },
  {
    model: 'NotificationEmailDelivery',
    table: 'notification_email_deliveries',
    column: 'status',
    values: ['PENDING', 'SENDING', 'ACCEPTED', 'FAILED'],
  },
  {
    model: 'StaffAttendance',
    table: 'staff_attendance',
    column: 'outcome',
    values: ['PRESENT', 'ABSENT', 'EXCUSED'],
  },
  {
    model: 'StaffLeave',
    table: 'staff_leaves',
    column: 'status',
    values: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'WITHDRAWN'],
  },
  {
    model: 'AttendanceCorrection',
    table: 'attendance_corrections',
    column: 'status',
    values: ['PENDING', 'APPROVED', 'REJECTED'],
  },
  {
    model: 'HrisRequestEvent',
    table: 'hris_request_events',
    column: 'status',
    values: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'WITHDRAWN'],
  },
  {
    model: 'BookingChange',
    table: 'booking_changes',
    column: 'status',
    values: [
      'PENDING',
      'AWAITING_CONTACT',
      'AWAITING_PAYMENT',
      'APPROVED',
      'REJECTED',
      'WITHDRAWN',
      'SUPERSEDED',
      'EXPIRED',
    ],
  },
] as const;

const MINIMUM_COVERAGE = 2;

type SeedClock = {
  baseDate: Date;
  volatileNow: Date;
};

let activeSeedClock: SeedClock | undefined;

export function missingCoverageValues(
  values: readonly string[],
  counts: ReadonlyMap<string, number>,
  minimum = MINIMUM_COVERAGE,
): string[] {
  return values.filter((value) => (counts.get(value) ?? 0) < minimum);
}
import {
  PrismaClient,
  AccommodationTypeStatus,
  AccommodationUnitStatus,
  BookingExtraEffect,
  BookingExtraPricingMode,
  BookingExtraStatus,
  BookingPaymentRejectionCode,
  BookingPaymentRequestStatus,
  EquipmentAssetCondition,
  EquipmentAssetStatus,
  EquipmentPricingMode,
  EquipmentRentalChargeKind,
  EquipmentRentalStatus,
  EquipmentTrackingMode,
  EquipmentTypeStatus,
  PackagePricingMode,
  PackageStatus,
  PackageType,
  PaymentMethod,
  PaymentSubmissionStatus,
  Prisma,
  ReservationOccupantCategory,
  ReservationStatus,
} from '../src/generated/prisma/client';

import { seedFoundation } from './foundation-seed';
import { seedDemoAccounts } from './accounts-seed';
import {
  paymentAccountSnapshot,
  seedDemoPaymentAccounts,
} from './payment-accounts-seed';
import type { DemoPaymentAccount } from './payment-accounts-seed';

function quote(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

export function preparePreservedGalleryRow(row: Record<string, unknown>): void {
  const key = createHash('sha256').update(String(row.id)).digest('hex');
  row.provider_asset_id = `test-reused-${key}`;
  row.public_id = `munimuni/test-reused/${key}`;
  delete row.parent_name;
}

export async function main(
  connect: (
    connection: string,
  ) => Pick<PrismaClient, '$transaction' | '$disconnect'> = (connection) =>
    new PrismaClient({
      adapter: createDatabaseAdapter(connection, process.env.DATABASE_PROVIDER),
    }),
) {
  const baseDate = parseDemoBaseDate(process.env.DEMO_BASE_DATE);
  if (process.argv.includes('--preview')) {
    if (!process.env.DIRECT_URL) throw new Error('DIRECT_URL is required.');
    const target = new URL(process.env.DIRECT_URL);
    process.stdout.write(
      `Reset target: ${target.hostname}${target.pathname}\nDemo base date: ${baseDate.toISOString().slice(0, 10)}\nNo database connection or changes made.\n`,
    );
    return;
  }
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.TEST_DATABASE_RESET !== 'YES'
  ) {
    throw new Error(
      'Requires NODE_ENV=development and TEST_DATABASE_RESET=YES. Never use a production database.',
    );
  }
  if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
    throw new Error('Requires development or test mode.');
  const connection = process.env.DIRECT_URL;
  if (!connection) throw new Error('DIRECT_URL is required.');
  const target = new URL(connection);
  const identity = `${target.hostname}${target.pathname}`;
  if (process.env.TEST_DATABASE_RESET_TARGET !== identity) {
    throw new Error(
      `Set TEST_DATABASE_RESET_TARGET=${identity} to acknowledge the exact database being erased.`,
    );
  }
  const db = connect(connection);
  const previousSeedClock = activeSeedClock;
  activeSeedClock = { baseDate, volatileNow: new Date() };
  try {
    const report = await db.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(77823001)');
        const tables = models.map((model) => quote(model.dbName ?? model.name));
        await tx.$executeRawUnsafe(
          `LOCK TABLE ${tables.join(', ')} IN ACCESS EXCLUSIVE MODE`,
        );
        const galleries = [
          { model: 'PackageImage', parent: 'Package', field: 'packageId' },
          {
            model: 'AccommodationTypeImage',
            parent: 'AccommodationType',
            field: 'accommodationTypeId',
          },
          {
            model: 'EquipmentTypeImage',
            parent: 'EquipmentType',
            field: 'equipmentTypeId',
          },
        ];
        const saved = [];
        for (const gallery of galleries) {
          const model = models.find((item) => item.name === gallery.model)!;
          const parent = models.find((item) => item.name === gallery.parent)!;
          const field = model.fields.find(
            (item) => item.name === gallery.field,
          )!;
          const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
            `SELECT i.*, p.name AS parent_name FROM ${quote(model.dbName)} i JOIN ${quote(parent.dbName)} p ON p.id = i.${quote(field.dbName ?? field.name)} ORDER BY i.position, i.id`,
          );
          saved.push({ gallery, model, parent, field, rows });
        }
        await tx.$executeRawUnsafe(
          `TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY`,
        );
        await seedFoundation(tx);
        process.stdout.write('Seeding catalog and booking scenarios.\n');
        await seedDemoData(tx);
        process.stdout.write('Seeding HRIS and housekeeping scenarios.\n');
        await seedTestingFixtures(tx);
        await seedBookingChangeFixtures(tx);
        process.stdout.write('Restoring gallery links.\n');
        let preservedPhotos = 0;
        for (const { model, parent, field, rows } of saved) {
          if (!rows.length) continue;
          const parents = await tx.$queryRawUnsafe<
            { id: string; name: string }[]
          >(`SELECT id, name FROM ${quote(parent.dbName)} ORDER BY name`);
          await tx.$executeRawUnsafe(`DELETE FROM ${quote(model.dbName)}`);
          const positions = new Map<string, number>();
          for (const row of rows) {
            const owner =
              parents.find((item) => item.name === row.parent_name) ??
              parents[0];
            const position = positions.get(owner.id) ?? 0;
            positions.set(owner.id, position + 1);
            row[field.dbName ?? field.name] = owner.id;
            row.position = position;
            row.is_cover = position === 0;
            preparePreservedGalleryRow(row);
            const columns = Object.keys(row);
            await tx.$executeRawUnsafe(
              `INSERT INTO ${quote(model.dbName)} (${columns.map(quote).join(',')}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(',')})`,
              ...columns.map((column) => row[column]),
            );
            preservedPhotos++;
          }
        }
        process.stdout.write('Checking table and status coverage.\n');
        const counts: Record<string, number> = {};
        for (const model of models) {
          const table = model.dbName ?? model.name;
          const [row] = await tx.$queryRawUnsafe<{ count: bigint }[]>(
            `SELECT count(*) FROM ${quote(table)}`,
          );
          counts[table] = Number(row.count);
          if (!counts[table])
            throw new Error(`Seed coverage missing table: ${table}`);
          for (const field of model.fields.filter(
            (item) =>
              enums.has(item.type) && !item.isList && /Status$/.test(item.type),
          )) {
            const values = enums.get(field.type)!;
            const found = await tx.$queryRawUnsafe<
              { value: string; count: bigint }[]
            >(
              `SELECT ${quote(field.dbName ?? field.name)}::text AS value, count(*) AS count FROM ${quote(table)} GROUP BY ${quote(field.dbName ?? field.name)}`,
            );
            const missing = missingCoverageValues(
              values,
              new Map(found.map((item) => [item.value, Number(item.count)])),
            );
            if (missing.length)
              throw new Error(
                `Seed coverage below ${MINIMUM_COVERAGE} for ${model.name}.${field.name}: ${missing.join(', ')}`,
              );
          }
        }
        for (const [type, values] of enums) {
          const found = new Set<string>();
          for (const model of models) {
            for (const field of model.fields.filter(
              (item) => item.type === type,
            )) {
              const column = quote(field.dbName);
              const expression = field.isList
                ? `unnest(${column})::text`
                : `${column}::text`;
              const rows = await tx.$queryRawUnsafe<{ value: string }[]>(
                `SELECT DISTINCT ${expression} AS value FROM ${quote(model.dbName)}`,
              );
              for (const row of rows) found.add(row.value);
            }
          }
          const missing = values.filter((value) => !found.has(value));
          if (missing.length)
            throw new Error(
              `Seed coverage missing ${type}: ${missing.join(', ')}`,
            );
        }
        for (const { model, table, column, values } of STRING_STATUS_COVERAGE) {
          const rows = await tx.$queryRawUnsafe<
            { value: string; count: bigint }[]
          >(
            `SELECT ${quote(column)} AS value, count(*) AS count FROM ${quote(table)} GROUP BY ${quote(column)}`,
          );
          const missing = missingCoverageValues(
            values,
            new Map(rows.map((row) => [row.value, Number(row.count)])),
          );
          if (missing.length)
            throw new Error(
              `Seed coverage below ${MINIMUM_COVERAGE} for ${model}.${column}: ${missing.join(', ')}`,
            );
        }
        const [unlinkedRentalPayments] = await tx.$queryRawUnsafe<
          { count: bigint }[]
        >(
          'SELECT count(*) FROM equipment_rental_payments WHERE ledger_payment_id IS NULL',
        );
        if (Number(unlinkedRentalPayments.count))
          throw new Error(
            `Seed coverage missing equipment rental ledger links: ${unlinkedRentalPayments.count.toString()}`,
          );
        return {
          preservedPhotos,
          counts,
          demoBaseDate: baseDate.toISOString().slice(0, 10),
        };
      },
      { timeout: 300000, maxWait: 10000 },
    );
    process.stdout.write(
      `${JSON.stringify(report, null, 2)}\nTesting reset completed.\n`,
    );
  } finally {
    activeSeedClock = previousSeedClock;
    await db.$disconnect();
  }
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('prisma/reset-testing.ts'))
  main().catch((error: unknown) => {
    if (error instanceof Error) {
      const diagnostic = error as Error & {
        code?: string;
        meta?: { code?: string; message?: string };
        cause?: { code?: string };
      };
      const constraint = /constraint "([a-zA-Z0-9_]+)"/.exec(
        diagnostic.meta?.message ?? error.message,
      )?.[1];
      process.stderr.write(
        `${JSON.stringify({ errorType: error.name, code: diagnostic.code, sqlState: diagnostic.meta?.code, causeCode: diagnostic.cause?.code, constraint })}\n`,
      );
    }
    if (!(error instanceof Error))
      process.stderr.write(
        `${JSON.stringify({ errorType: typeof error, message: String(error) })}\n`,
      );
    if (
      error instanceof Error &&
      /^(Requires|DIRECT_URL|Set TEST_DATABASE_RESET_TARGET|Seed coverage missing)/.test(
        error.message,
      )
    )
      process.stderr.write(`${error.message}\n`);
    process.stderr.write(
      'No successful testing reset was committed. Check target acknowledgement, migrations, and fixture coverage. Database/provider details are suppressed.\n',
    );
    process.exitCode = 1;
  });

const DAY_MS = 24 * 60 * 60 * 1000;
const MONEY_ZERO = new Prisma.Decimal('0.00');

type ImageSource = {
  url: string;
  format: 'jpg' | 'png' | 'webp';
  width: number;
  height: number;
  sizeBytes: number;
};

// These are the public gallery URLs that existed immediately before the
// 2026-09-20 development reset. Only their public delivery URLs are reused.
// Seed-safe provider IDs prevent deleting the original Cloudinary assets when a
// demo gallery row is removed through the API.
const IMAGE = {
  basicDayTour: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788184580/munimuni/production/packages/9848f995-c9c8-41b2-b89a-1a54d785fc59/c85ea902-e9a1-4fce-ad63-10913e1ba261.jpg',
    format: 'jpg',
    width: 612,
    height: 408,
    sizeBytes: 38_679,
  },
  cottageDayTour: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788184632/munimuni/production/packages/01359b01-17c1-4915-b745-3d16cd4aa2d0/3e5b98bc-5bc6-4e27-830c-12328ff6c1ec.jpg',
    format: 'jpg',
    width: 835,
    height: 525,
    sizeBytes: 72_833,
  },
  overnight: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788184029/munimuni/production/packages/94c6cd2f-4016-42f0-80d4-6eeb88709c99/1664e943-d270-4e9a-85ac-a4e6ff12c959.jpg',
    format: 'jpg',
    width: 739,
    height: 415,
    sizeBytes: 68_131,
  },
  coupleDayTour: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788184842/munimuni/production/packages/0ef8c3cd-811a-49f0-aabb-ea66120ea386/8247e79d-f60a-47a6-92bd-a453375d2b21.jpg',
    format: 'jpg',
    width: 612,
    height: 360,
    sizeBytes: 27_853,
  },
  presidentialCover: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788183245/munimuni/production/packages/2ea41416-46b9-4dcd-adf2-c6d8412fc825/caeb724f-04ec-4073-9579-276958808130.jpg',
    format: 'jpg',
    width: 2160,
    height: 1440,
    sizeBytes: 314_327,
  },
  presidentialGallery: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788685108/munimuni/production/packages/2ea41416-46b9-4dcd-adf2-c6d8412fc825/a987ae28-1069-4e8a-aece-f6101d51d292.png',
    format: 'png',
    width: 1920,
    height: 1080,
    sizeBytes: 1_886_037,
  },
  poolsideCottage: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788183840/munimuni/production/accommodation-types/ec0b8220-4d08-4d0c-9117-b1a433cdd037/721a873e-a91f-4e6c-a2ac-297856dad486.jpg',
    format: 'jpg',
    width: 1024,
    height: 683,
    sizeBytes: 142_507,
  },
  familyRoomCover: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788183655/munimuni/production/accommodation-types/87d2206f-fe29-4534-9411-2f36c9be9c3d/889158aa-13e3-4b55-8d4b-5a516711a44e.jpg',
    format: 'jpg',
    width: 844,
    height: 363,
    sizeBytes: 63_517,
  },
  familyRoomGallery: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788746698/munimuni/production/accommodation-types/87d2206f-fe29-4534-9411-2f36c9be9c3d/f0152f1d-9360-43c2-93fa-08221afa8e23.jpg',
    format: 'jpg',
    width: 3024,
    height: 4032,
    sizeBytes: 948_962,
  },
  lifeVest: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788113399/munimuni/production/equipment-types/ae76c25c-e184-4e9a-85b0-72cb7a607fa2/42b6e96b-72f1-4321-b24e-89b96beddd0f.webp',
    format: 'webp',
    width: 1024,
    height: 819,
    sizeBytes: 29_566,
  },
} satisfies Record<string, ImageSource>;

function image(
  key: string,
  source: ImageSource,
  position = 0,
  isCover = position === 0,
) {
  return {
    providerAssetId: `demo-reused-${key}-${position}`,
    publicId: `munimuni/demo-reused/${key}-${position}`,
    secureUrl: source.url,
    format: source.format,
    mimeType: `image/${source.format === 'jpg' ? 'jpeg' : source.format}`,
    width: source.width,
    height: source.height,
    sizeBytes: source.sizeBytes,
    altText: `${key.replaceAll('-', ' ')} demo image`,
    position,
    isCover,
  };
}

export async function seedDemoData(
  prisma: Prisma.TransactionClient,
): Promise<void> {
  if (process.env.NODE_ENV === 'production')
    throw new Error('Demo fixtures are development-only');
  const [superadmin, admin, manager, frontDesk] =
    await seedDemoAccounts(prisma);

  await prisma.authSession.create({
    data: {
      userId: admin.id,
      refreshTokenHash: createHash('sha256')
        .update('expired-demo-refresh-token')
        .digest('hex'),
      userAgent: 'Demo expired session',
      ipAddress: '127.0.0.1',
      expiresAt: instant(-30, '00:00'),
      revokedAt: instant(-30, '00:00'),
    },
  });

  await prisma.resortSetting.update({
    where: { id: 1 },
    data: {
      bookingChangeCutoffDays: 0,
      bookingCancellationCutoffDays: 0,
      bookingChangePaymentWindowMinutes: 30,
      checkoutHoldMinutes: 10,
      dayTourDailyCapacity: 100,
      overnightCheckInTime: '14:00',
      overnightCheckOutTime: '12:00',
      dayTourCheckInTime: '08:00',
      dayTourCheckOutTime: '17:00',
      rentalOpeningTime: '06:00',
      rentalCutoffTime: '17:00',
    },
  });

  const paymentAccounts = await seedDemoPaymentAccounts(prisma);

  const amenities = await Promise.all(
    [
      ['Swimming Pool', 'Access to the main resort swimming pool', true],
      ['Air Conditioning', 'Air-conditioned accommodation', true],
      ['Private Bathroom', 'Private bathroom and shower', true],
      ['Grill Area', 'Dedicated outdoor grilling area', true],
      ['Karaoke', 'Legacy amenity retained for inactive-state testing', false],
    ].map(([name, description, isActive]) =>
      prisma.amenity.create({
        data: {
          name: String(name),
          description: String(description),
          isActive: Boolean(isActive),
        },
      }),
    ),
  );

  const cottage = await prisma.accommodationType.create({
    data: {
      name: 'Poolside Cottage',
      description: 'Open-air cottage intended for day use',
      maxGuests: 10,
      status: AccommodationTypeStatus.ACTIVE,
      amenities: {
        create: [amenities[0], amenities[3]].map(({ id }) => ({
          amenityId: id,
        })),
      },
      images: { create: image('poolside-cottage', IMAGE.poolsideCottage) },
      units: {
        create: [
          { code: 'COTTAGE-01', name: 'Poolside Cottage 1' },
          { code: 'COTTAGE-02', name: 'Poolside Cottage 2' },
          { code: 'COTTAGE-03', name: 'Poolside Cottage 3' },
          {
            code: 'COTTAGE-04',
            name: 'Poolside Cottage 4',
            status: AccommodationUnitStatus.INACTIVE,
          },
        ],
      },
    },
    include: { units: true },
  });
  const room = await prisma.accommodationType.create({
    data: {
      name: 'Family Room',
      description: 'Air-conditioned overnight room for four guests',
      maxGuests: 4,
      status: AccommodationTypeStatus.ACTIVE,
      amenities: {
        create: [amenities[0], amenities[1], amenities[2]].map(({ id }) => ({
          amenityId: id,
        })),
      },
      images: {
        create: [
          image('family-room', IMAGE.familyRoomCover),
          image('family-room', IMAGE.familyRoomGallery, 1, false),
        ],
      },
      units: {
        create: [
          { code: 'ROOM-01', name: 'Family Room 1' },
          { code: 'ROOM-02', name: 'Family Room 2' },
          { code: 'ROOM-03', name: 'Family Room 3' },
          { code: 'ROOM-04', name: 'Family Room 4' },
          {
            code: 'ROOM-05',
            name: 'Family Room 5',
            status: AccommodationUnitStatus.MAINTENANCE,
          },
          {
            code: 'ROOM-06',
            name: 'Family Room 6',
            status: AccommodationUnitStatus.MAINTENANCE,
          },
          { code: 'ROOM-07', name: 'Family Room 7' },
          { code: 'ROOM-08', name: 'Family Room 8' },
        ],
      },
    },
    include: { units: true },
  });
  await prisma.accommodationType.create({
    data: {
      name: 'Garden Villa (Inactive)',
      description: 'Inactive accommodation profile for admin filtering',
      maxGuests: 6,
      status: AccommodationTypeStatus.INACTIVE,
      units: {
        create: [
          {
            code: 'VILLA-01',
            name: 'Garden Villa 1',
            status: AccommodationUnitStatus.INACTIVE,
          },
        ],
      },
    },
  });
  await prisma.accommodationType.create({
    data: {
      name: 'Lakeside Villa (Inactive)',
      description: 'Second inactive accommodation profile for demo filtering',
      maxGuests: 8,
      status: AccommodationTypeStatus.INACTIVE,
      units: {
        create: [
          {
            code: 'VILLA-02',
            name: 'Lakeside Villa 1',
            status: AccommodationUnitStatus.INACTIVE,
          },
        ],
      },
    },
  });

  const basicDayTour = await prisma.package.create({
    data: {
      name: 'Basic Day Tour',
      slug: 'basic-day-tour',
      shortDescription: 'Entrance-only day access',
      type: PackageType.DAY_TOUR,
      pricingMode: PackagePricingMode.PER_PERSON,
      basePrice: decimal('250.00'),
      status: PackageStatus.ACTIVE,
      inclusions: { create: [{ text: 'Swimming pool access', position: 0 }] },
      images: { create: image('basic-day-tour', IMAGE.basicDayTour) },
    },
  });
  const cottageDayTour = await prisma.package.create({
    data: {
      name: 'Family Cottage Day Tour',
      slug: 'family-cottage-day-tour',
      shortDescription: 'Day access with one poolside cottage',
      type: PackageType.DAY_TOUR,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: decimal('3500.00'),
      includedGuests: 10,
      status: PackageStatus.ACTIVE,
      requirements: {
        create: [{ accommodationTypeId: cottage.id, quantity: 1 }],
      },
      inclusions: {
        create: [
          { text: 'Use of one poolside cottage', position: 0 },
          { text: 'Swimming pool access', position: 1 },
        ],
      },
      images: {
        create: image('family-cottage-day-tour', IMAGE.cottageDayTour),
      },
    },
  });
  const overnight = await prisma.package.create({
    data: {
      name: 'Family Overnight Escape',
      slug: 'family-overnight-escape',
      shortDescription: 'Two family rooms for an overnight group',
      type: PackageType.OVERNIGHT,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: decimal('12500.00'),
      additionalGuestPrice: decimal('750.00'),
      includedGuests: 4,
      maxGuests: 8,
      status: PackageStatus.ACTIVE,
      requirements: {
        create: [{ accommodationTypeId: room.id, quantity: 2 }],
      },
      inclusions: {
        create: [
          { text: 'Two family rooms', position: 0 },
          { text: 'Swimming pool access', position: 1 },
        ],
      },
      images: { create: image('family-overnight-escape', IMAGE.overnight) },
    },
  });
  await prisma.package.create({
    data: {
      name: 'Draft Presidential Retreat',
      slug: 'draft-presidential-retreat',
      shortDescription: 'Draft package for admin workflow testing',
      type: PackageType.OVERNIGHT,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: decimal('18000.00'),
      additionalGuestPrice: decimal('1000.00'),
      includedGuests: 4,
      maxGuests: 8,
      status: PackageStatus.DRAFT,
      requirements: {
        create: [{ accommodationTypeId: room.id, quantity: 2 }],
      },
      images: {
        create: [
          image('draft-presidential-retreat', IMAGE.presidentialCover),
          image(
            'draft-presidential-retreat',
            IMAGE.presidentialGallery,
            1,
            false,
          ),
        ],
      },
    },
  });
  await prisma.package.create({
    data: {
      name: 'Draft Sunset Villa',
      slug: 'draft-sunset-villa',
      shortDescription: 'Second draft package for the presentation catalog',
      type: PackageType.OVERNIGHT,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: decimal('15000.00'),
      additionalGuestPrice: decimal('900.00'),
      includedGuests: 2,
      maxGuests: 6,
      status: PackageStatus.DRAFT,
      requirements: {
        create: [{ accommodationTypeId: room.id, quantity: 1 }],
      },
    },
  });
  await prisma.package.create({
    data: {
      name: 'Inactive Couples Day Tour',
      slug: 'inactive-couples-day-tour',
      shortDescription: 'Inactive package for admin filtering',
      type: PackageType.DAY_TOUR,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: decimal('1800.00'),
      includedGuests: 2,
      status: PackageStatus.INACTIVE,
      inclusions: { create: [{ text: 'Pool access for two', position: 0 }] },
      images: {
        create: image('inactive-couples-day-tour', IMAGE.coupleDayTour),
      },
    },
  });
  await prisma.package.create({
    data: {
      name: 'Inactive Garden Picnic',
      slug: 'inactive-garden-picnic',
      shortDescription: 'Second inactive package for admin filtering',
      type: PackageType.DAY_TOUR,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: decimal('2200.00'),
      includedGuests: 4,
      status: PackageStatus.INACTIVE,
      inclusions: { create: [{ text: 'Garden access', position: 0 }] },
    },
  });

  const dayTourVoucher = await prisma.voucher.create({
    data: {
      code: 'STAY10',
      name: 'Overnight discount',
      status: 'ACTIVE',
      discountType: 'PERCENTAGE',
      value: decimal('10.00'),
      applicationBasis: 'SUBTOTAL',
      chargeScope: 'PACKAGE_ONLY',
      packageType: PackageType.OVERNIGHT,
      targets: { create: [{ packageId: overnight.id }] },
    },
  });
  await prisma.voucher.create({
    data: {
      code: 'DAY15',
      name: 'Day tour welcome discount',
      status: 'ACTIVE',
      discountType: 'PERCENTAGE',
      value: decimal('15.00'),
      applicationBasis: 'SUBTOTAL',
      chargeScope: 'PACKAGE_ONLY',
      packageType: PackageType.DAY_TOUR,
      targets: { create: [{ packageId: basicDayTour.id }] },
    },
  });
  const retiredVoucher = await prisma.voucher.create({
    data: {
      code: 'LEGACY5',
      name: 'Legacy overnight discount',
      status: 'INACTIVE',
      discountType: 'AMOUNT',
      value: decimal('500.00'),
      applicationBasis: 'PER_NIGHT',
      chargeScope: 'PACKAGE_AND_EXTRAS',
      packageType: PackageType.OVERNIGHT,
      targets: { create: [{ packageId: overnight.id }] },
    },
  });
  const consumedVoucher = await prisma.voucher.create({
    data: {
      code: 'USED5',
      name: 'Consumed overnight discount',
      status: 'INACTIVE',
      discountType: 'AMOUNT',
      value: decimal('500.00'),
      applicationBasis: 'SUBTOTAL',
      chargeScope: 'PACKAGE_ONLY',
      packageType: PackageType.OVERNIGHT,
      targets: { create: [{ packageId: overnight.id }] },
    },
  });
  const releasedVoucher = await prisma.voucher.create({
    data: {
      code: 'RELEASED5',
      name: 'Released overnight discount',
      status: 'INACTIVE',
      discountType: 'AMOUNT',
      value: decimal('500.00'),
      applicationBasis: 'SUBTOTAL',
      chargeScope: 'PACKAGE_ONLY',
      packageType: PackageType.OVERNIGHT,
      targets: { create: [{ packageId: overnight.id }] },
    },
  });
  const secondConsumedVoucher = await prisma.voucher.create({
    data: {
      code: 'USED6',
      name: 'Second consumed overnight discount',
      status: 'INACTIVE',
      discountType: 'AMOUNT',
      value: decimal('300.00'),
      applicationBasis: 'SUBTOTAL',
      chargeScope: 'PACKAGE_ONLY',
      packageType: PackageType.OVERNIGHT,
      targets: { create: [{ packageId: overnight.id }] },
    },
  });
  const secondReleasedVoucher = await prisma.voucher.create({
    data: {
      code: 'RELEASED6',
      name: 'Second released overnight discount',
      status: 'INACTIVE',
      discountType: 'AMOUNT',
      value: decimal('300.00'),
      applicationBasis: 'SUBTOTAL',
      chargeScope: 'PACKAGE_ONLY',
      packageType: PackageType.OVERNIGHT,
      targets: { create: [{ packageId: overnight.id }] },
    },
  });

  const earlyCheckInData = {
    name: 'Early Check-in',
    description:
      'Arrive from 10:00 instead of the standard overnight check-in time.',
    status: BookingExtraStatus.ACTIVE,
    applicablePackageTypes: [PackageType.OVERNIGHT],
    pricingMode: BookingExtraPricingMode.FLAT,
    price: decimal('500.00'),
    maxQuantity: null,
    effect: BookingExtraEffect.EARLY_CHECK_IN,
    earlyCheckInTime: '10:00',
  };
  const earlyCheckIn = await prisma.bookingExtra.upsert({
    where: { slug: 'early-check-in' },
    update: earlyCheckInData,
    create: { slug: 'early-check-in', ...earlyCheckInData },
  });
  const corkageData = {
    name: 'Corkage',
    description: 'Bring outside food or beverages, charged per quantity.',
    status: BookingExtraStatus.ACTIVE,
    applicablePackageTypes: [PackageType.DAY_TOUR, PackageType.OVERNIGHT],
    pricingMode: BookingExtraPricingMode.PER_QUANTITY,
    price: decimal('500.00'),
    maxQuantity: 10,
    effect: BookingExtraEffect.NONE,
    earlyCheckInTime: null,
  };
  const corkage = await prisma.bookingExtra.upsert({
    where: { slug: 'corkage' },
    update: corkageData,
    create: { slug: 'corkage', ...corkageData },
  });
  await prisma.bookingExtra.createMany({
    data: [
      {
        name: 'Breakfast Tray',
        slug: 'breakfast-tray',
        description: 'Breakfast charged per guest.',
        status: BookingExtraStatus.ACTIVE,
        applicablePackageTypes: [PackageType.OVERNIGHT],
        pricingMode: BookingExtraPricingMode.PER_GUEST,
        price: decimal('250.00'),
        effect: BookingExtraEffect.NONE,
      },
      {
        name: 'Nightly Parking',
        slug: 'nightly-parking',
        description: 'Parking charged for every booked night.',
        status: BookingExtraStatus.ACTIVE,
        applicablePackageTypes: [PackageType.OVERNIGHT],
        pricingMode: BookingExtraPricingMode.PER_NIGHT,
        price: decimal('200.00'),
        effect: BookingExtraEffect.NONE,
      },
      {
        name: 'Retired Picnic Setup',
        slug: 'retired-picnic-setup',
        description: 'Inactive catalog item for admin filtering.',
        status: BookingExtraStatus.INACTIVE,
        applicablePackageTypes: [PackageType.DAY_TOUR],
        pricingMode: BookingExtraPricingMode.FLAT,
        price: decimal('750.00'),
        effect: BookingExtraEffect.NONE,
      },
      {
        name: 'Retired Bonfire Setup',
        slug: 'retired-bonfire-setup',
        description: 'Second inactive catalog item for admin filtering.',
        status: BookingExtraStatus.INACTIVE,
        applicablePackageTypes: [PackageType.OVERNIGHT],
        pricingMode: BookingExtraPricingMode.FLAT,
        price: decimal('900.00'),
        effect: BookingExtraEffect.NONE,
      },
    ],
  });

  const kayak = await prisma.equipmentType.create({
    data: {
      name: 'Single Kayak',
      description: 'One-person recreational kayak',
      trackingMode: EquipmentTrackingMode.INDIVIDUAL,
      capacity: 1,
      rentalPrice: decimal('350.00'),
      pricingMode: EquipmentPricingMode.PER_HOUR,
      status: EquipmentTypeStatus.ACTIVE,
      assets: {
        create: [
          {
            code: 'KAYAK-001',
            condition: EquipmentAssetCondition.GOOD,
          },
          {
            code: 'KAYAK-002',
            condition: EquipmentAssetCondition.GOOD,
          },
          {
            code: 'KAYAK-003',
            condition: EquipmentAssetCondition.GOOD,
            status: EquipmentAssetStatus.MAINTENANCE,
          },
          {
            code: 'KAYAK-004',
            condition: EquipmentAssetCondition.DAMAGED,
            status: EquipmentAssetStatus.RETIRED,
          },
          {
            code: 'KAYAK-005',
            condition: EquipmentAssetCondition.DAMAGED,
            status: EquipmentAssetStatus.RETIRED,
          },
        ],
      },
    },
    include: { assets: true },
  });
  const lifeVest = await prisma.equipmentType.create({
    data: {
      name: 'Adult Life Vest',
      description: 'Quantity-tracked guest safety equipment',
      trackingMode: EquipmentTrackingMode.QUANTITY,
      rentalPrice: decimal('50.00'),
      pricingMode: EquipmentPricingMode.PER_USE,
      totalQuantity: 30,
      unavailableQuantity: 4,
      status: EquipmentTypeStatus.ACTIVE,
      images: { create: image('adult-life-vest', IMAGE.lifeVest) },
    },
  });

  await prisma.equipmentType.create({
    data: {
      name: 'Double Kayak',
      description: 'Inactive two-person rental awaiting stock',
      trackingMode: EquipmentTrackingMode.QUANTITY,
      capacity: 2,
      rentalPrice: decimal('500.00'),
      pricingMode: EquipmentPricingMode.PER_HOUR,
      totalQuantity: 0,
      unavailableQuantity: 0,
      status: EquipmentTypeStatus.INACTIVE,
    },
  });
  await prisma.equipmentType.create({
    data: {
      name: 'Inactive Paddle Board',
      description: 'Inactive rental awaiting inventory delivery',
      trackingMode: EquipmentTrackingMode.QUANTITY,
      capacity: 1,
      rentalPrice: decimal('450.00'),
      pricingMode: EquipmentPricingMode.PER_HOUR,
      totalQuantity: 0,
      unavailableQuantity: 0,
      status: EquipmentTypeStatus.INACTIVE,
    },
  });

  const guestRows = await Promise.all(
    [
      ['Maria', 'Santos', 'maria.santos@example.com', '+639171111111'],
      ['Jose', 'Reyes', 'jose.reyes@example.com', '+639172222222'],
      ['Ana', 'Cruz', 'ana.cruz@example.com', '+639173333333'],
      ['Carlo', 'Mendoza', 'carlo.mendoza@example.com', '+639174444444'],
      ['Liza', 'Garcia', 'liza.garcia@example.com', '+639175555555'],
      ['Nico', 'Flores', 'nico.flores@example.com', '+639176666666'],
      ['Bea', 'Ramos', 'bea.ramos@example.com', '+639177777777'],
      ['Paolo', 'Lim', 'paolo.lim@example.com', '+639178888888'],
    ].map(([firstName, lastName, email, phone]) =>
      prisma.guestProfile.create({
        data: { firstName, lastName, email, phone, address: 'Quezon Province' },
      }),
    ),
  );
  const [maria, jose, ana, carlo, liza, nico, bea, paolo] = guestRows;

  const confirmedBalanceDue = await createReservation(prisma, {
    reference: 'MUNI-1000000000000001',
    guest: maria,
    packageRecord: basicDayTour,
    startOffset: 5,
    endOffset: 6,
    guestCount: 4,
    entrancePrice: '300.00',
    chargedGuests: 4,
    entranceSubtotal: '1200.00',
    total: '1200.00',
    status: ReservationStatus.CONFIRMED,
    createdOffset: -2,
    inclusions: ['Swimming pool access'],
  });
  const confirmed = await createReservation(prisma, {
    reference: 'MUNI-1000000000000002',
    guest: jose,
    packageRecord: overnight,
    startOffset: 3,
    endOffset: 4,
    guestCount: 6,
    basePrice: '12500.00',
    packageSubtotal: '12500.00',
    extrasSubtotal: '1000.00',
    total: '13500.00',
    status: ReservationStatus.CONFIRMED,
    createdOffset: -4,
    fullPayment: true,
    checkInTime: '10:00',
    inclusions: ['Two family rooms', 'Swimming pool access'],
    requirement: { type: room, quantity: 2 },
    extras: [extraLine(earlyCheckIn, 1, 0), extraLine(corkage, 1, 1)],
    occupants: 6,
  });
  const checkedIn = await createReservation(prisma, {
    reference: 'MUNI-1000000000000003',
    guest: ana,
    packageRecord: overnight,
    startOffset: 0,
    endOffset: 1,
    guestCount: 4,
    basePrice: '12500.00',
    packageSubtotal: '12500.00',
    extrasSubtotal: '1000.00',
    total: '13500.00',
    status: ReservationStatus.CHECKED_IN,
    createdOffset: -5,
    fullPayment: true,
    inclusions: ['Two family rooms', 'Swimming pool access'],
    requirement: { type: room, quantity: 2 },
    extras: [extraLine(corkage, 2, 0)],
    occupants: 4,
    checkedInAt: instant(0, '06:30'),
    checkedInByUserId: frontDesk.id,
  });
  const checkedOut = await createReservation(prisma, {
    reference: 'MUNI-1000000000000004',
    guest: carlo,
    packageRecord: overnight,
    startOffset: -4,
    endOffset: -3,
    guestCount: 2,
    basePrice: '12500.00',
    packageSubtotal: '12500.00',
    total: '12500.00',
    status: ReservationStatus.CHECKED_OUT,
    createdOffset: -10,
    fullPayment: true,
    inclusions: ['Two family rooms', 'Swimming pool access'],
    requirement: { type: room, quantity: 2 },
    occupants: 2,
    checkedInAt: instant(-4, '14:15'),
    checkedInByUserId: frontDesk.id,
    checkedOutAt: instant(-3, '10:45'),
    checkedOutByUserId: frontDesk.id,
  });
  const checkedInSecond = await createReservation(prisma, {
    reference: 'MUNI-1000000000000008',
    guest: liza,
    packageRecord: overnight,
    startOffset: 0,
    endOffset: 1,
    guestCount: 2,
    basePrice: '12500.00',
    packageSubtotal: '12500.00',
    total: '12500.00',
    status: ReservationStatus.CHECKED_IN,
    createdOffset: -3,
    fullPayment: true,
    inclusions: ['Two family rooms', 'Swimming pool access'],
    requirement: { type: room, quantity: 1 },
    occupants: 2,
    checkedInAt: instant(0, '07:00'),
    checkedInByUserId: frontDesk.id,
  });
  const checkedOutSecond = await createReservation(prisma, {
    reference: 'MUNI-1000000000000009',
    guest: paolo,
    packageRecord: overnight,
    startOffset: -6,
    endOffset: -5,
    guestCount: 2,
    basePrice: '12500.00',
    packageSubtotal: '12500.00',
    total: '12500.00',
    status: ReservationStatus.CHECKED_OUT,
    createdOffset: -12,
    fullPayment: true,
    inclusions: ['Two family rooms', 'Swimming pool access'],
    requirement: { type: room, quantity: 1 },
    occupants: 2,
    checkedInAt: instant(-6, '14:00'),
    checkedInByUserId: frontDesk.id,
    checkedOutAt: instant(-5, '11:00'),
    checkedOutByUserId: frontDesk.id,
  });
  const confirmedRejectedBalanceProof = await createReservation(prisma, {
    reference: 'MUNI-1000000000000005',
    guest: liza,
    packageRecord: cottageDayTour,
    startOffset: 7,
    endOffset: 8,
    guestCount: 10,
    basePrice: '3500.00',
    packageSubtotal: '3500.00',
    total: '3500.00',
    status: ReservationStatus.CONFIRMED,
    createdOffset: -4,
    inclusions: ['Use of one poolside cottage', 'Swimming pool access'],
    requirement: { type: cottage, quantity: 1 },
  });
  const cancelled = await createReservation(prisma, {
    reference: 'MUNI-1000000000000006',
    guest: nico,
    packageRecord: basicDayTour,
    startOffset: 8,
    endOffset: 9,
    guestCount: 3,
    entrancePrice: '250.00',
    chargedGuests: 3,
    entranceSubtotal: '750.00',
    total: '750.00',
    status: ReservationStatus.CANCELLED,
    createdOffset: -6,
    fullPayment: true,
    inclusions: ['Swimming pool access'],
  });
  await createReservation(prisma, {
    reference: 'MUNI-1000000000000007',
    guest: bea,
    packageRecord: basicDayTour,
    startOffset: -1,
    endOffset: 0,
    guestCount: 2,
    entrancePrice: '250.00',
    chargedGuests: 2,
    entranceSubtotal: '500.00',
    total: '500.00',
    status: ReservationStatus.CANCELLED,
    createdOffset: -8,
    inclusions: ['Swimming pool access'],
  });

  await assignReservation(prisma, confirmed, room.units.slice(0, 2), true);
  await assignReservation(prisma, checkedIn, room.units.slice(2, 4), true);
  await assignReservation(prisma, checkedOut, room.units.slice(0, 2), true);
  await assignReservation(
    prisma,
    checkedInSecond,
    room.units.slice(0, 1),
    true,
  );
  await assignReservation(
    prisma,
    checkedOutSecond,
    room.units.slice(2, 3),
    true,
  );
  await prisma.reservationUnitOccupancy.createMany({
    data: room.units
      .slice(0, 1)
      .concat(room.units.slice(2, 4))
      .map((unit) => ({
        accommodationUnitId: unit.id,
        reservationId:
          unit.id === room.units[0].id ? checkedInSecond.id : checkedIn.id,
        occupiedAt: instant(0, '06:30'),
      })),
  });

  const confirmedPayment = await createPayment(
    prisma,
    confirmed.id,
    'PAY-DEMO-CONFIRMED',
    '13500.00',
    frontDesk.id,
    -4,
    paymentAccounts.wallet,
  );
  const confirmedDownpayment = await createPayment(
    prisma,
    confirmedBalanceDue.id,
    'PAY-DEMO-DOWNPAYMENT',
    '600.00',
    frontDesk.id,
    -2,
    paymentAccounts.wallet,
  );
  await createPayment(
    prisma,
    checkedIn.id,
    'PAY-DEMO-CHECKED-IN',
    '13500.00',
    frontDesk.id,
    -5,
    paymentAccounts.wallet,
  );
  const checkedOutPayment = await createPayment(
    prisma,
    checkedOut.id,
    'PAY-DEMO-CHECKED-OUT',
    '12500.00',
    manager.id,
    -10,
    paymentAccounts.bank,
  );
  await createPayment(
    prisma,
    checkedInSecond.id,
    'PAY-DEMO-CHECKED-IN-2',
    '12500.00',
    frontDesk.id,
    -3,
    paymentAccounts.wallet,
  );
  const checkedOutSecondPayment = await createPayment(
    prisma,
    checkedOutSecond.id,
    'PAY-DEMO-CHECKED-OUT-2',
    '12500.00',
    manager.id,
    -12,
    paymentAccounts.bank,
  );
  const cancelledPayment = await createPayment(
    prisma,
    cancelled.id,
    'PAY-DEMO-CANCELLED',
    '750.00',
    frontDesk.id,
    -6,
    paymentAccounts.wallet,
  );
  const voidedPayment = await prisma.payment.create({
    data: {
      reference: 'PAY-DEMO-VOIDED',
      reservationId: confirmedBalanceDue.id,
      amount: decimal('200.00'),
      method: PaymentMethod.CASH,
      note: 'Voided payment example',
      receivedAt: instant(-1, '09:00'),
      recordedByUserId: frontDesk.id,
      voidedAt: instant(-1, '09:30'),
      voidedByUserId: manager.id,
      voidReason: 'Incorrect reservation selected',
    },
  });
  void voidedPayment;

  const activeRefund = await prisma.paymentRefund.create({
    data: {
      reference: 'REF-DEMO-ACTIVE',
      paymentId: cancelledPayment.id,
      amount: decimal('750.00'),
      method: PaymentMethod.E_WALLET,
      reason: 'Cancelled booking refund',
      refundedAt: instant(-4, '10:00'),
      recordedByUserId: manager.id,
    },
  });
  await prisma.paymentRefund.create({
    data: {
      reference: 'REF-DEMO-VOIDED',
      paymentId: checkedOutPayment.id,
      amount: decimal('500.00'),
      method: PaymentMethod.CASH,
      reason: 'Demo refund later corrected',
      refundedAt: instant(-2, '09:00'),
      recordedByUserId: manager.id,
      voidedAt: instant(-2, '10:00'),
      voidedByUserId: admin.id,
      voidReason: 'Refund recorded against the wrong payment',
    },
  });
  void activeRefund;

  for (const data of [
    proofSubmission({
      reservationId: confirmedBalanceDue.id,
      key: 'pending',
      amount: '600.00',
      status: PaymentSubmissionStatus.PENDING,
      submittedOffset: -1,
    }),
    proofSubmission({
      reservationId: confirmedRejectedBalanceProof.id,
      key: 'rejected',
      amount: '1750.00',
      status: PaymentSubmissionStatus.REJECTED,
      submittedOffset: -3,
      reviewedOffset: -2,
      reviewedByUserId: admin.id,
      rejectionReason: 'Amount does not match the submitted receipt',
    }),
    proofSubmission({
      reservationId: checkedOut.id,
      key: 'approved',
      amount: '12500.00',
      status: PaymentSubmissionStatus.APPROVED,
      method: paymentAccounts.bank.method,
      submittedOffset: -10,
      reviewedOffset: -10,
      reviewedByUserId: admin.id,
      paymentId: checkedOutPayment.id,
    }),
  ])
    await prisma.paymentSubmission.create({ data });
  for (const data of [
    proofSubmission({
      reservationId: checkedInSecond.id,
      key: 'pending-2',
      amount: '500.00',
      status: PaymentSubmissionStatus.PENDING,
      submittedOffset: 0,
    }),
    proofSubmission({
      reservationId: confirmedRejectedBalanceProof.id,
      key: 'rejected-2',
      amount: '1200.00',
      status: PaymentSubmissionStatus.REJECTED,
      submittedOffset: -4,
      reviewedOffset: -3,
      reviewedByUserId: admin.id,
      rejectionReason: 'Second presentation rejection example',
    }),
    proofSubmission({
      reservationId: checkedOutSecond.id,
      key: 'approved-2',
      amount: '12500.00',
      status: PaymentSubmissionStatus.APPROVED,
      method: paymentAccounts.bank.method,
      submittedOffset: -12,
      reviewedOffset: -12,
      reviewedByUserId: admin.id,
      paymentId: checkedOutSecondPayment.id,
    }),
  ])
    await prisma.paymentSubmission.create({ data });

  const approvedSnapshot = bookingSnapshot({
    packageRecord: overnight,
    guest: jose,
    startOffset: 3,
    endOffset: 4,
    guestCount: 6,
    packageSubtotal: '12500.00',
    extrasSubtotal: '1000.00',
    total: '13500.00',
    checkInTime: '10:00',
    inclusions: ['Two family rooms', 'Swimming pool access'],
    requirement: { type: room, quantity: 2 },
    extras: [extraLine(earlyCheckIn, 1, 0), extraLine(corkage, 1, 1)],
  });
  await prisma.bookingPaymentRequest.create({
    data: bookingRequestData({
      sequence: '0000000000000001',
      status: BookingPaymentRequestStatus.APPROVED,
      packageRecord: overnight,
      guest: jose,
      startOffset: 3,
      endOffset: 4,
      guestCount: 6,
      snapshot: approvedSnapshot,
      quotedTotal: '13500.00',
      total: '13500.00',
      amount: '13500.00',
      submittedOffset: -4,
      reviewedOffset: -4,
      reviewedByUserId: admin.id,
      reservationId: confirmed.id,
      paymentId: confirmedPayment.id,
    }),
  });

  const pendingReviewRequest = await prisma.bookingPaymentRequest.create({
    data: bookingRequestData({
      sequence: '0000000000000002',
      status: BookingPaymentRequestStatus.PENDING_REVIEW,
      packageRecord: overnight,
      guest: paolo,
      startOffset: 10,
      endOffset: 11,
      guestCount: 4,
      snapshot: bookingSnapshot({
        packageRecord: overnight,
        guest: paolo,
        startOffset: 10,
        endOffset: 11,
        guestCount: 4,
        packageSubtotal: '12500.00',
        extrasSubtotal: '500.00',
        total: '13000.00',
        checkInTime: '10:00',
        inclusions: ['Two family rooms', 'Swimming pool access'],
        requirement: { type: room, quantity: 2 },
        extras: [extraLine(earlyCheckIn, 1, 0)],
      }),
      quotedTotal: '13000.00',
      total: '13000.00',
      amount: '13000.00',
      submittedOffset: 0,
    }),
  });
  await prisma.reservationUnitAssignment.createMany({
    data: room.units.slice(0, 2).map((unit) => ({
      bookingPaymentRequestId: pendingReviewRequest.id,
      accommodationUnitId: unit.id,
      startDate: dateAt(10),
      endDate: dateAt(11),
    })),
  });
  await prisma.bookingPaymentRequest.create({
    data: bookingRequestData({
      sequence: '0000000000000009',
      status: BookingPaymentRequestStatus.PENDING_REVIEW,
      packageRecord: basicDayTour,
      guest: maria,
      startOffset: 18,
      endOffset: 19,
      guestCount: 2,
      snapshot: bookingSnapshot({
        packageRecord: basicDayTour,
        guest: maria,
        startOffset: 18,
        endOffset: 19,
        guestCount: 2,
        entrancePrice: '250.00',
        chargedGuests: 2,
        entranceSubtotal: '500.00',
        total: '500.00',
        inclusions: ['Swimming pool access'],
      }),
      quotedTotal: '500.00',
      total: '500.00',
      amount: '500.00',
      submittedOffset: 0,
    }),
  });

  const activeHoldCreatedAt = new Date(seedVolatileNow().getTime() - 60_000);
  const activeCheckoutHold = await prisma.checkoutHold.create({
    data: {
      reference: 'HOLD-0000000000000010',
      status: 'ACTIVE',
      package: { connect: { id: overnight.id } },
      packageType: overnight.type,
      startDate: dateAt(20),
      endDate: dateAt(21),
      guestCount: 4,
      contactEmail: nico.email!,
      bookingSnapshot: bookingSnapshot({
        packageRecord: overnight,
        guest: nico,
        startOffset: 20,
        endOffset: 21,
        guestCount: 4,
        packageSubtotal: '12500.00',
        total: '12500.00',
        inclusions: ['Two family rooms', 'Swimming pool access'],
        requirement: { type: room, quantity: 2 },
      }),
      totalAmount: decimal('12500.00'),
      paymentOption: 'FULL',
      downpaymentPercentage: 50,
      requiredInitialAmount: decimal('12500.00'),
      createdAt: activeHoldCreatedAt,
      expiresAt: new Date(activeHoldCreatedAt.getTime() + 9 * 60_000),
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('demo-active-checkout-hold'),
      unitHolds: {
        create: room.units.slice(2, 4).map((unit) => ({
          accommodationUnitId: unit.id,
          startDate: dateAt(20),
          endDate: dateAt(21),
        })),
      },
    },
  });
  void activeCheckoutHold;

  const expiredHoldAt = instant(-1, '08:00');
  const expiredCheckoutHold = await prisma.checkoutHold.create({
    data: {
      reference: 'HOLD-0000000000000011',
      status: 'EXPIRED',
      package: { connect: { id: overnight.id } },
      packageType: overnight.type,
      startDate: dateAt(22),
      endDate: dateAt(23),
      guestCount: 4,
      contactEmail: bea.email!,
      bookingSnapshot: bookingSnapshot({
        packageRecord: overnight,
        guest: bea,
        startOffset: 22,
        endOffset: 23,
        guestCount: 4,
        packageSubtotal: '12500.00',
        total: '12500.00',
        inclusions: ['Two family rooms', 'Swimming pool access'],
        requirement: { type: room, quantity: 2 },
      }),
      totalAmount: decimal('12500.00'),
      paymentOption: 'FULL',
      downpaymentPercentage: 50,
      requiredInitialAmount: decimal('12500.00'),
      createdAt: expiredHoldAt,
      expiresAt: new Date(expiredHoldAt.getTime() + 10 * 60_000),
      expiredAt: new Date(expiredHoldAt.getTime() + 10 * 60_000),
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('demo-expired-checkout-hold'),
      unitHolds: {
        create: room.units.slice(0, 2).map((unit) => ({
          accommodationUnitId: unit.id,
          startDate: dateAt(22),
          endDate: dateAt(23),
          blocksAvailability: false,
        })),
      },
    },
  });
  void expiredCheckoutHold;
  await prisma.checkoutHold.create({
    data: {
      reference: 'HOLD-0000000000000012',
      status: 'ACTIVE',
      package: { connect: { id: overnight.id } },
      packageType: overnight.type,
      startDate: dateAt(24),
      endDate: dateAt(25),
      guestCount: 4,
      contactEmail: paolo.email!,
      bookingSnapshot: bookingSnapshot({
        packageRecord: overnight,
        guest: paolo,
        startOffset: 24,
        endOffset: 25,
        guestCount: 4,
        packageSubtotal: '12500.00',
        total: '12500.00',
        inclusions: ['Two family rooms', 'Swimming pool access'],
        requirement: { type: room, quantity: 2 },
      }),
      totalAmount: decimal('12500.00'),
      paymentOption: 'FULL',
      downpaymentPercentage: 50,
      requiredInitialAmount: decimal('12500.00'),
      createdAt: activeHoldCreatedAt,
      expiresAt: new Date(activeHoldCreatedAt.getTime() + 9 * 60_000),
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('demo-active-checkout-hold-2'),
    },
  });
  const secondExpiredHoldAt = instant(-2, '08:00');
  await prisma.checkoutHold.create({
    data: {
      reference: 'HOLD-0000000000000013',
      status: 'EXPIRED',
      package: { connect: { id: overnight.id } },
      packageType: overnight.type,
      startDate: dateAt(26),
      endDate: dateAt(27),
      guestCount: 4,
      contactEmail: maria.email!,
      bookingSnapshot: bookingSnapshot({
        packageRecord: overnight,
        guest: maria,
        startOffset: 26,
        endOffset: 27,
        guestCount: 4,
        packageSubtotal: '12500.00',
        total: '12500.00',
        inclusions: ['Two family rooms', 'Swimming pool access'],
        requirement: { type: room, quantity: 2 },
      }),
      totalAmount: decimal('12500.00'),
      paymentOption: 'FULL',
      downpaymentPercentage: 50,
      requiredInitialAmount: decimal('12500.00'),
      createdAt: secondExpiredHoldAt,
      expiresAt: new Date(secondExpiredHoldAt.getTime() + 10 * 60_000),
      expiredAt: new Date(secondExpiredHoldAt.getTime() + 10 * 60_000),
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('demo-expired-checkout-hold-2'),
    },
  });

  await prisma.voucherRedemption.createMany({
    data: [
      {
        voucherId: retiredVoucher.id,
        status: 'HELD',
        checkoutHoldId: activeCheckoutHold.id,
        heldAt: activeHoldCreatedAt,
      },
      {
        voucherId: consumedVoucher.id,
        status: 'CONSUMED',
        reservationId: confirmed.id,
        consumedAt: instant(0, '09:30'),
      },
      {
        voucherId: releasedVoucher.id,
        status: 'RELEASED',
        checkoutHoldId: expiredCheckoutHold.id,
        heldAt: expiredHoldAt,
        releasedAt: instant(-1, '09:30'),
        releaseReason: 'Fixture release',
      },
    ],
  });
  const secondActiveHold = await prisma.checkoutHold.findUniqueOrThrow({
    where: { reference: 'HOLD-0000000000000012' },
    select: { id: true },
  });
  const secondExpiredHold = await prisma.checkoutHold.findUniqueOrThrow({
    where: { reference: 'HOLD-0000000000000013' },
    select: { id: true },
  });
  await prisma.voucherRedemption.createMany({
    data: [
      {
        voucherId: dayTourVoucher.id,
        status: 'HELD',
        checkoutHoldId: secondActiveHold.id,
        heldAt: activeHoldCreatedAt,
      },
      {
        voucherId: secondConsumedVoucher.id,
        status: 'CONSUMED',
        reservationId: checkedInSecond.id,
        consumedAt: instant(0, '09:30'),
      },
      {
        voucherId: secondReleasedVoucher.id,
        status: 'RELEASED',
        checkoutHoldId: secondExpiredHold.id,
        heldAt: secondExpiredHoldAt,
        releasedAt: instant(-1, '09:30'),
        releaseReason: 'Fixture release',
      },
    ],
  });

  const dayTourSnapshot = bookingSnapshot({
    packageRecord: basicDayTour,
    guest: bea,
    startOffset: 12,
    endOffset: 13,
    guestCount: 2,
    entrancePrice: '250.00',
    chargedGuests: 2,
    entranceSubtotal: '500.00',
    total: '500.00',
    inclusions: ['Swimming pool access'],
  });
  const rejectedDayTourSnapshot = bookingSnapshot({
    packageRecord: basicDayTour,
    guest: liza,
    startOffset: 13,
    endOffset: 14,
    guestCount: 2,
    entrancePrice: '250.00',
    chargedGuests: 2,
    entranceSubtotal: '500.00',
    total: '500.00',
    inclusions: ['Swimming pool access'],
  });
  for (const data of [
    bookingRequestData({
      sequence: '0000000000000003',
      status: BookingPaymentRequestStatus.REJECTED,
      rejectionCode: BookingPaymentRejectionCode.PRICE_CHANGED,
      packageRecord: basicDayTour,
      guest: bea,
      startOffset: 12,
      endOffset: 13,
      guestCount: 2,
      snapshot: dayTourSnapshot,
      quotedTotal: '450.00',
      total: '500.00',
      amount: '450.00',
      submittedOffset: 0,
    }),
    bookingRequestData({
      sequence: '0000000000000004',
      status: BookingPaymentRequestStatus.REJECTED,
      packageRecord: basicDayTour,
      guest: liza,
      startOffset: 13,
      endOffset: 14,
      guestCount: 2,
      snapshot: rejectedDayTourSnapshot,
      quotedTotal: '500.00',
      total: '500.00',
      amount: '500.00',
      submittedOffset: -2,
      reviewedOffset: -1,
      reviewedByUserId: admin.id,
      rejectionReason: 'Payment proof could not be verified',
    }),
    bookingRequestData({
      sequence: '0000000000000005',
      status: BookingPaymentRequestStatus.REJECTED,
      rejectionCode: BookingPaymentRejectionCode.PAYMENT_WINDOW_EXPIRED,
      packageRecord: basicDayTour,
      guest: liza,
      startOffset: 14,
      endOffset: 15,
      guestCount: 2,
      snapshot: bookingSnapshot({
        packageRecord: basicDayTour,
        guest: liza,
        startOffset: 14,
        endOffset: 15,
        guestCount: 2,
        entrancePrice: '250.00',
        chargedGuests: 2,
        entranceSubtotal: '500.00',
        total: '500.00',
        inclusions: ['Swimming pool access'],
      }),
      quotedTotal: '500.00',
      total: '500.00',
      amount: '500.00',
      submittedOffset: -5,
      reviewedOffset: -5,
      reviewedByUserId: admin.id,
      rejectionReason:
        'Payment proof arrived after the checkout window expired',
    }),
    bookingRequestData({
      sequence: '0000000000000006',
      status: BookingPaymentRequestStatus.REJECTED,
      rejectionCode: BookingPaymentRejectionCode.AMOUNT_MISMATCH,
      packageRecord: basicDayTour,
      guest: bea,
      startOffset: 15,
      endOffset: 16,
      guestCount: 2,
      snapshot: bookingSnapshot({
        packageRecord: basicDayTour,
        guest: bea,
        startOffset: 15,
        endOffset: 16,
        guestCount: 2,
        entrancePrice: '250.00',
        chargedGuests: 2,
        entranceSubtotal: '500.00',
        total: '500.00',
        inclusions: ['Swimming pool access'],
      }),
      quotedTotal: '500.00',
      total: '500.00',
      amount: '250.00',
      submittedOffset: -3,
      reviewedOffset: -3,
      reviewedByUserId: admin.id,
      rejectionReason: 'Submitted amount did not match the required amount',
    }),
    bookingRequestData({
      sequence: '0000000000000007',
      status: BookingPaymentRequestStatus.APPROVED,
      paymentOption: 'DOWNPAYMENT',
      downpaymentPercentage: 50,
      requiredInitialAmount: '600.00',
      packageRecord: basicDayTour,
      guest: maria,
      startOffset: 5,
      endOffset: 6,
      guestCount: 4,
      snapshot: bookingSnapshot({
        packageRecord: basicDayTour,
        guest: maria,
        startOffset: 5,
        endOffset: 6,
        guestCount: 4,
        entrancePrice: '300.00',
        chargedGuests: 4,
        entranceSubtotal: '1200.00',
        total: '1200.00',
        inclusions: ['Swimming pool access'],
      }),
      quotedTotal: '1200.00',
      total: '1200.00',
      amount: '600.00',
      submittedOffset: -2,
      reviewedOffset: -2,
      reviewedByUserId: admin.id,
      reservationId: confirmedBalanceDue.id,
      paymentId: confirmedDownpayment.id,
    }),
    bookingRequestData({
      sequence: '0000000000000008',
      status: BookingPaymentRequestStatus.REJECTED,
      rejectionCode: BookingPaymentRejectionCode.INVENTORY_UNAVAILABLE,
      packageRecord: basicDayTour,
      guest: nico,
      startOffset: 16,
      endOffset: 17,
      guestCount: 2,
      snapshot: bookingSnapshot({
        packageRecord: basicDayTour,
        guest: nico,
        startOffset: 16,
        endOffset: 17,
        guestCount: 2,
        entrancePrice: '250.00',
        chargedGuests: 2,
        entranceSubtotal: '500.00',
        total: '500.00',
        inclusions: ['Swimming pool access'],
      }),
      quotedTotal: '500.00',
      total: '500.00',
      amount: '500.00',
      submittedOffset: -4,
      reviewedOffset: -4,
      reviewedByUserId: admin.id,
      rejectionReason: 'The requested inventory was no longer available',
    }),
  ])
    await prisma.bookingPaymentRequest.create({ data });

  const issuedRentalOffset = seedVolatileNow() >= instant(0, '07:00') ? 0 : -1;
  const issuedRental = await prisma.equipmentRental.create({
    data: {
      reference: 'RENT-DEMO-ISSUED',
      reservationId: checkedIn.id,
      equipmentTypeId: lifeVest.id,
      equipmentTypeName: lifeVest.name,
      trackingMode: EquipmentTrackingMode.QUANTITY,
      quantity: 2,
      returnedQuantity: 0,
      status: EquipmentRentalStatus.ISSUED,
      serviceDate: dateAt(issuedRentalOffset),
      openingTime: '06:00',
      cutoffTime: '17:00',
      issuedAt: instant(issuedRentalOffset, '07:00'),
      dueAt: instant(issuedRentalOffset, '17:00'),
      issuedByUserId: frontDesk.id,
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('issued-rental'),
    },
  });
  await prisma.equipmentRentalCharge.createMany({
    data: [
      {
        rentalId: issuedRental.id,
        kind: EquipmentRentalChargeKind.INITIAL,
        amount: decimal('100.00'),
        rateSnapshot: rentalRateSnapshot({
          serviceOffset: issuedRentalOffset,
          pricingMode: EquipmentPricingMode.PER_USE,
          price: '50.00',
          intervalMinutes: null,
          blocks: 1,
          quantity: 2,
          amount: '100.00',
          startsAt: instant(issuedRentalOffset, '07:00'),
          dueAt: instant(issuedRentalOffset, '17:00'),
        }),
        recordedByUserId: frontDesk.id,
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: fingerprint('issued-rental-initial'),
      },
      {
        rentalId: issuedRental.id,
        kind: EquipmentRentalChargeKind.EXTRA,
        amount: decimal('50.00'),
        reason: 'Demo additional cleaning charge',
        recordedByUserId: manager.id,
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: fingerprint('issued-rental-extra'),
      },
    ],
  });
  const issuedRentalPaymentKey = randomUUID();
  const issuedRentalLedger = await prisma.payment.create({
    data: {
      reference: 'PAY-DEMO-RENTAL-ISSUED',
      equipmentRentalId: issuedRental.id,
      amount: decimal('100.00'),
      purpose: 'EQUIPMENT_RENTAL',
      method: PaymentMethod.CASH,
      note: 'Equipment rental payment',
      receivedAt: instant(issuedRentalOffset, '07:00'),
      recordedByUserId: frontDesk.id,
      idempotencyKey: issuedRentalPaymentKey,
      idempotencyFingerprint: fingerprint('issued-rental-payment'),
    },
  });
  await prisma.equipmentRentalPayment.create({
    data: {
      reference: 'RPAY-DEMO-ISSUED',
      ledgerPaymentId: issuedRentalLedger.id,
      rentalId: issuedRental.id,
      amount: decimal('100.00'),
      method: PaymentMethod.CASH,
      receivedAt: instant(issuedRentalOffset, '07:00'),
      recordedByUserId: frontDesk.id,
      idempotencyKey: issuedRentalPaymentKey,
      idempotencyFingerprint: fingerprint('issued-rental-payment'),
    },
  });

  const rentableKayak = kayak.assets.find(
    ({ status }) => status === EquipmentAssetStatus.AVAILABLE,
  );
  if (!rentableKayak) throw new Error('Demo kayak asset is missing');
  const returnedRental = await prisma.equipmentRental.create({
    data: {
      reference: 'RENT-DEMO-RETURNED',
      reservationId: checkedOut.id,
      equipmentTypeId: kayak.id,
      equipmentTypeName: kayak.name,
      trackingMode: EquipmentTrackingMode.INDIVIDUAL,
      quantity: 1,
      returnedQuantity: 1,
      status: EquipmentRentalStatus.RETURNED,
      serviceDate: dateAt(-4),
      openingTime: '06:00',
      cutoffTime: '17:00',
      issuedAt: instant(-4, '07:00'),
      dueAt: instant(-4, '09:00'),
      returnedAt: instant(-4, '08:45'),
      issuedByUserId: frontDesk.id,
      returnedByUserId: frontDesk.id,
      returnIdempotencyKey: randomUUID(),
      returnIdempotencyFingerprint: fingerprint('returned-rental-return'),
      returnAssessment: {
        assetConditions: [
          { equipmentAssetId: rentableKayak.id, condition: 'GOOD' },
        ],
        damagedQuantity: 0,
        note: null,
      },
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('returned-rental'),
    },
  });
  await prisma.equipmentRentalAssetAssignment.create({
    data: {
      rentalId: returnedRental.id,
      equipmentAssetId: rentableKayak.id,
      equipmentTypeId: kayak.id,
    },
  });
  await prisma.equipmentRentalCharge.create({
    data: {
      rentalId: returnedRental.id,
      kind: EquipmentRentalChargeKind.INITIAL,
      amount: decimal('700.00'),
      rateSnapshot: rentalRateSnapshot({
        serviceOffset: -4,
        pricingMode: EquipmentPricingMode.PER_HOUR,
        price: '350.00',
        intervalMinutes: 60,
        blocks: 2,
        quantity: 1,
        amount: '700.00',
        startsAt: instant(-4, '07:00'),
        dueAt: instant(-4, '09:00'),
      }),
      recordedByUserId: frontDesk.id,
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('returned-rental-charge'),
    },
  });
  const returnedRentalPaymentKey = randomUUID();
  const returnedRentalLedger = await prisma.payment.create({
    data: {
      reference: 'PAY-DEMO-RENTAL-RETURNED',
      equipmentRentalId: returnedRental.id,
      amount: decimal('700.00'),
      purpose: 'EQUIPMENT_RENTAL',
      receivingAccountId: paymentAccounts.wallet.id,
      receivingAccountSnapshot: paymentAccountSnapshot(paymentAccounts.wallet),
      method: PaymentMethod.E_WALLET,
      externalReference: 'GCASH-RENTAL-DEMO',
      note: 'Equipment rental payment',
      receivedAt: instant(-4, '07:00'),
      recordedByUserId: frontDesk.id,
      createdAt: instant(-4, '07:00'),
      idempotencyKey: returnedRentalPaymentKey,
      idempotencyFingerprint: fingerprint('returned-rental-payment'),
    },
  });
  const voidedRentalPaymentKey = randomUUID();
  const voidedRentalLedger = await prisma.payment.create({
    data: {
      reference: 'PAY-DEMO-RENTAL-VOIDED',
      equipmentRentalId: returnedRental.id,
      amount: decimal('50.00'),
      purpose: 'EQUIPMENT_RENTAL',
      method: PaymentMethod.CASH,
      note: 'Duplicate rental payment',
      receivedAt: instant(-4, '08:00'),
      recordedByUserId: frontDesk.id,
      voidedAt: instant(-4, '08:15'),
      voidedByUserId: manager.id,
      voidReason: 'Duplicate rental payment',
      createdAt: instant(-4, '08:00'),
      idempotencyKey: voidedRentalPaymentKey,
      idempotencyFingerprint: fingerprint('voided-rental-payment'),
    },
  });
  await prisma.equipmentRentalPayment.createMany({
    data: [
      {
        reference: 'RPAY-DEMO-RETURNED',
        ledgerPaymentId: returnedRentalLedger.id,
        rentalId: returnedRental.id,
        amount: decimal('700.00'),
        method: PaymentMethod.E_WALLET,
        externalReference: 'GCASH-RENTAL-DEMO',
        receivedAt: instant(-4, '07:00'),
        recordedByUserId: frontDesk.id,
        createdAt: instant(-4, '07:00'),
        idempotencyKey: returnedRentalPaymentKey,
        idempotencyFingerprint: fingerprint('returned-rental-payment'),
      },
      {
        reference: 'RPAY-DEMO-VOIDED',
        ledgerPaymentId: voidedRentalLedger.id,
        rentalId: returnedRental.id,
        amount: decimal('50.00'),
        method: PaymentMethod.CASH,
        receivedAt: instant(-4, '08:00'),
        recordedByUserId: frontDesk.id,
        voidedAt: instant(-4, '08:15'),
        voidedByUserId: manager.id,
        voidReason: 'Duplicate rental payment',
        voidIdempotencyKey: randomUUID(),
        voidIdempotencyFingerprint: fingerprint('void-rental-payment'),
        createdAt: instant(-4, '08:00'),
        idempotencyKey: voidedRentalPaymentKey,
        idempotencyFingerprint: fingerprint('voided-rental-payment'),
      },
    ],
  });

  await seedWalkInFixtures(prisma);
  await seedPriceRuleFixtures(prisma, {
    basicDayTour,
    cottageDayTour,
    overnight,
  });
  await seedBookingDateBlockFixtures(prisma, superadmin.id, admin.id);

  await prisma.auditLog.createMany({
    data: [
      {
        actorUserId: superadmin.id,
        action: 'DEMO_DATA_SEEDED',
        targetType: 'SYSTEM',
        details: {
          purpose: 'Frontend and API testing',
          includesAllReservationStatuses: true,
          includesAllBookingPaymentRequestStatuses: true,
        },
      },
      {
        actorUserId: admin.id,
        action: 'RESORT_SETTINGS_UPDATED',
        targetType: 'RESORT_SETTINGS',
        details: { dayTourDailyCapacity: 100 },
      },
    ],
  });
}

async function seedPriceRuleFixtures(
  db: Prisma.TransactionClient,
  packages: {
    basicDayTour: { id: string };
    cottageDayTour: { id: string };
    overnight: { id: string };
  },
) {
  await db.packagePriceRule.createMany({
    data: [
      {
        packageId: packages.basicDayTour.id,
        name: 'Presentation weekday entrance rate',
        unit: 'PER_GUEST',
        amount: decimal('300.00'),
        kind: 'WEEKDAY',
        dayOfWeek: 5,
        status: 'ACTIVE',
        createdAt: instant(-6, '09:00'),
      },
      {
        packageId: packages.cottageDayTour.id,
        name: 'Presentation cottage weekend rate',
        unit: 'PER_PACKAGE',
        amount: decimal('3800.00'),
        kind: 'WEEKDAY',
        dayOfWeek: 6,
        status: 'ACTIVE',
        createdAt: instant(-5, '09:00'),
      },
      {
        packageId: packages.overnight.id,
        name: 'Presentation overnight peak rate',
        unit: 'PER_NIGHT',
        amount: decimal('14000.00'),
        kind: 'DATE_RANGE',
        startDate: dateAt(30),
        endDate: dateAt(32),
        status: 'ACTIVE',
        createdAt: instant(-4, '09:00'),
      },
      {
        packageId: packages.basicDayTour.id,
        name: 'Presentation weekday shoulder rate',
        unit: 'PER_GUEST',
        amount: decimal('275.00'),
        kind: 'DATE_RANGE',
        startDate: dateAt(33),
        endDate: dateAt(35),
        status: 'ACTIVE',
        createdAt: instant(-3, '09:00'),
      },
      {
        packageId: packages.basicDayTour.id,
        name: 'Retired entrance weekday rate',
        unit: 'PER_GUEST',
        amount: decimal('220.00'),
        kind: 'WEEKDAY',
        dayOfWeek: 1,
        status: 'INACTIVE',
        createdAt: instant(-20, '09:00'),
      },
      {
        packageId: packages.cottageDayTour.id,
        name: 'Retired cottage date range rate',
        unit: 'PER_PACKAGE',
        amount: decimal('3000.00'),
        kind: 'DATE_RANGE',
        startDate: dateAt(40),
        endDate: dateAt(42),
        status: 'INACTIVE',
        createdAt: instant(-19, '09:00'),
      },
      {
        packageId: packages.overnight.id,
        name: 'Retired overnight weekday rate',
        unit: 'PER_NIGHT',
        amount: decimal('11000.00'),
        kind: 'WEEKDAY',
        dayOfWeek: 2,
        status: 'INACTIVE',
        createdAt: instant(-18, '09:00'),
      },
      {
        packageId: packages.overnight.id,
        name: 'Retired overnight date range rate',
        unit: 'PER_NIGHT',
        amount: decimal('10000.00'),
        kind: 'DATE_RANGE',
        startDate: dateAt(43),
        endDate: dateAt(45),
        status: 'INACTIVE',
        createdAt: instant(-17, '09:00'),
      },
    ],
  });
}

async function seedBookingDateBlockFixtures(
  db: Prisma.TransactionClient,
  activeActorId: string,
  inactiveActorId: string,
) {
  await db.bookingDateBlock.createMany({
    data: [
      {
        startDate: dateAt(60),
        endDate: dateAt(62),
        reason: 'Private resort event',
        status: 'ACTIVE',
        createdByUserId: activeActorId,
        createdAt: instant(-4, '09:00'),
      },
      {
        startDate: dateAt(70),
        endDate: dateAt(72),
        reason: 'Annual maintenance shutdown',
        status: 'ACTIVE',
        createdByUserId: inactiveActorId,
        createdAt: instant(-3, '09:00'),
      },
      {
        startDate: dateAt(80),
        endDate: dateAt(82),
        reason: 'Past event block',
        status: 'INACTIVE',
        createdByUserId: activeActorId,
        createdAt: instant(-10, '09:00'),
        deactivatedByUserId: inactiveActorId,
        deactivatedAt: instant(-2, '09:00'),
      },
      {
        startDate: dateAt(90),
        endDate: dateAt(92),
        reason: 'Released date block',
        status: 'INACTIVE',
        createdByUserId: inactiveActorId,
        createdAt: instant(-9, '09:00'),
        deactivatedByUserId: activeActorId,
        deactivatedAt: instant(-1, '09:00'),
      },
    ],
  });
}

type DemoGuest = {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string;
};

type DemoPackage = {
  id: string;
  name: string;
  type: PackageType;
  pricingMode: PackagePricingMode;
};

type DemoAccommodation = {
  id: string;
  name: string;
  maxGuests: number;
};

type DemoExtra = {
  id: string;
  name: string;
  pricingMode: BookingExtraPricingMode;
  price: Prisma.Decimal;
  effect: BookingExtraEffect;
  earlyCheckInTime: string | null;
};

type ExtraLine = {
  bookingExtraId: string;
  name: string;
  pricingMode: BookingExtraPricingMode;
  unitPrice: Prisma.Decimal;
  quantity: number;
  subtotal: Prisma.Decimal;
  effect: BookingExtraEffect;
  earlyCheckInTime: string | null;
  position: number;
};

type ReservationSeed = {
  reference: string;
  guest: DemoGuest;
  packageRecord: DemoPackage;
  startOffset: number;
  endOffset: number;
  guestCount: number;
  basePrice?: string;
  entrancePrice?: string;
  includedGuests?: number;
  chargedGuests?: number;
  packageSubtotal?: string;
  entranceSubtotal?: string;
  extrasSubtotal?: string;
  total: string;
  status: ReservationStatus;
  createdOffset: number;
  fullPayment?: boolean;
  checkInTime?: string;
  inclusions: string[];
  requirement?: { type: DemoAccommodation; quantity: number };
  extras?: ExtraLine[];
  occupants?: number;
  checkedInAt?: Date;
  checkedInByUserId?: string;
  checkedOutAt?: Date;
  checkedOutByUserId?: string;
};

async function createReservation(
  prisma: Prisma.TransactionClient,
  input: ReservationSeed,
) {
  const packageSubtotal = input.packageSubtotal ?? '0.00';
  const entranceSubtotal = input.entranceSubtotal ?? '0.00';
  const extrasSubtotal = input.extrasSubtotal ?? '0.00';
  const fullPayment = input.fullPayment ?? false;
  return prisma.reservation.create({
    data: {
      bookingReference: input.reference,
      guestProfileId: input.guest.id,
      packageId: input.packageRecord.id,
      packageName: input.packageRecord.name,
      packageType: input.packageRecord.type,
      pricingMode: input.packageRecord.pricingMode,
      startDate: dateAt(input.startOffset),
      endDate: dateAt(input.endOffset),
      guestCount: input.guestCount,
      contactFirstName: input.guest.firstName,
      contactLastName: input.guest.lastName,
      contactEmail: input.guest.email,
      contactPhone: input.guest.phone,
      specialRequests: 'Demo booking for frontend verification',
      internalNotes: `Seeded ${input.status.toLowerCase()} scenario`,
      packageBasePrice: input.basePrice ? decimal(input.basePrice) : null,
      entrancePricePerGuest: input.entrancePrice
        ? decimal(input.entrancePrice)
        : null,
      includedGuests: input.includedGuests ?? null,
      chargedEntranceGuestCount: input.chargedGuests ?? 0,
      packageSubtotal: decimal(packageSubtotal),
      entranceSubtotal: decimal(entranceSubtotal),
      extrasSubtotal: decimal(extrasSubtotal),
      totalAmount: decimal(input.total),
      paymentOption: fullPayment ? 'FULL' : 'DOWNPAYMENT',
      depositPercentage: fullPayment ? 100 : 50,
      requiredDepositAmount: decimal(
        fullPayment ? input.total : decimal(input.total).mul('0.5').toFixed(2),
      ),
      checkInTime:
        input.checkInTime ??
        (input.packageRecord.type === PackageType.OVERNIGHT
          ? '14:00'
          : '08:00'),
      checkOutTime:
        input.packageRecord.type === PackageType.OVERNIGHT ? '12:00' : '17:00',
      confirmedAt: (
        [
          ReservationStatus.CONFIRMED,
          ReservationStatus.CHECKED_IN,
          ReservationStatus.CHECKED_OUT,
        ] as ReservationStatus[]
      ).includes(input.status)
        ? instant(input.createdOffset, '10:00')
        : null,
      checkedInAt: input.checkedInAt,
      checkedInByUserId: input.checkedInByUserId,
      checkedOutAt: input.checkedOutAt,
      checkedOutByUserId: input.checkedOutByUserId,
      status: input.status,
      createdAt: instant(input.createdOffset, '08:00'),
      inclusions: {
        create: input.inclusions.map((text, position) => ({ text, position })),
      },
      accommodationRequirements: input.requirement
        ? {
            create: [
              {
                accommodationTypeId: input.requirement.type.id,
                accommodationTypeName: input.requirement.type.name,
                maxGuestsPerUnit: input.requirement.type.maxGuests,
                quantity: input.requirement.quantity,
              },
            ],
          }
        : undefined,
      extras: input.extras?.length
        ? {
            create: input.extras,
          }
        : undefined,
      occupants: input.occupants
        ? {
            create: Array.from({ length: input.occupants }, (_, position) => ({
              firstName:
                position === 0 ? input.guest.firstName : `Guest${position + 1}`,
              lastName: position === 0 ? input.guest.lastName : 'Demo',
              category:
                position === input.occupants! - 1 && input.occupants! > 2
                  ? ReservationOccupantCategory.MINOR
                  : ReservationOccupantCategory.ADULT,
              email: position === 0 ? input.guest.email : null,
              phone: position === 0 ? input.guest.phone : null,
              position,
            })),
          }
        : undefined,
    },
    include: { accommodationRequirements: true },
  });
}

async function assignReservation(
  prisma: Prisma.TransactionClient,
  reservation: {
    startDate: Date;
    endDate: Date;
    accommodationRequirements: Array<{ id: string }>;
  },
  units: Array<{ id: string }>,
  blocksAvailability: boolean,
) {
  const requirement = reservation.accommodationRequirements[0];
  if (!requirement) throw new Error('Reservation requirement is missing');
  await prisma.reservationUnitAssignment.createMany({
    data: units.map((unit) => ({
      reservationRequirementId: requirement.id,
      accommodationUnitId: unit.id,
      startDate: reservation.startDate,
      endDate: reservation.endDate,
      blocksAvailability,
    })),
  });
}

async function createPayment(
  prisma: Prisma.TransactionClient,
  reservationId: string,
  reference: string,
  amount: string,
  recordedByUserId: string,
  receivedOffset: number,
  account?: DemoPaymentAccount,
) {
  return prisma.payment.create({
    data: {
      reference,
      reservationId,
      amount: decimal(amount),
      method: account?.method ?? PaymentMethod.E_WALLET,
      externalReference: `GCASH-${reference}`,
      receivedAt: instant(receivedOffset, '09:00'),
      recordedByUserId,
      ...(account
        ? {
            receivingAccountId: account.id,
            receivingAccountSnapshot: paymentAccountSnapshot(account),
          }
        : {}),
    },
  });
}

function extraLine(
  extra: DemoExtra,
  quantity: number,
  position: number,
): ExtraLine {
  return {
    bookingExtraId: extra.id,
    name: extra.name,
    pricingMode: extra.pricingMode,
    unitPrice: extra.price,
    quantity,
    subtotal: extra.price.mul(quantity),
    effect: extra.effect,
    earlyCheckInTime: extra.earlyCheckInTime,
    position,
  };
}

function proofSubmission(input: {
  reservationId: string;
  key: string;
  amount: string;
  status: PaymentSubmissionStatus;
  submittedOffset: number;
  reviewedOffset?: number;
  reviewedByUserId?: string;
  rejectionReason?: string;
  paymentId?: string;
  method?: PaymentMethod | null;
}) {
  return {
    reservationId: input.reservationId,
    amount: decimal(input.amount),
    method: input.method ?? null,
    externalReference: `DEMO-${input.key.toUpperCase()}`,
    evidence: {
      create: {
        providerAssetId: `demo-proof-${input.key}`,
        publicId: `munimuni/demo/proof-${input.key}`,
        format: 'jpg',
        mimeType: 'image/jpeg',
        width: 1080,
        height: 1920,
        sizeBytes: 180_000,
        paymentId: input.paymentId ?? null,
        createdAt: instant(input.submittedOffset, '08:00'),
      },
    },
    status: input.status,
    submittedAt: instant(input.submittedOffset, '08:00'),
    reviewedAt:
      input.reviewedOffset === undefined
        ? null
        : instant(input.reviewedOffset, '10:00'),
    reviewedByUserId: input.reviewedByUserId ?? null,
    rejectionReason: input.rejectionReason ?? null,
    paymentId: input.paymentId ?? null,
  };
}

function bookingSnapshot(input: {
  packageRecord: DemoPackage;
  guest: DemoGuest;
  startOffset: number;
  endOffset: number;
  guestCount: number;
  packageSubtotal?: string;
  entrancePrice?: string;
  chargedGuests?: number;
  entranceSubtotal?: string;
  extrasSubtotal?: string;
  total: string;
  checkInTime?: string;
  inclusions: string[];
  requirement?: { type: DemoAccommodation; quantity: number };
  extras?: ExtraLine[];
}): Prisma.InputJsonObject {
  return {
    version: 3,
    schedule: {
      checkInTime:
        input.checkInTime ??
        (input.packageRecord.type === PackageType.OVERNIGHT
          ? '14:00'
          : '08:00'),
      checkOutTime:
        input.packageRecord.type === PackageType.OVERNIGHT ? '12:00' : '17:00',
    },
    package: {
      id: input.packageRecord.id,
      name: input.packageRecord.name,
      type: input.packageRecord.type,
      pricingMode: input.packageRecord.pricingMode,
      basePrice:
        input.packageRecord.type === PackageType.OVERNIGHT ? '12500.00' : null,
      entrancePricePerGuest: input.entrancePrice ?? null,
      includedGuests: null,
      inclusions: input.inclusions.map((text, position) => ({
        text,
        position,
      })),
      accommodationRequirements: input.requirement
        ? [
            {
              accommodationTypeId: input.requirement.type.id,
              accommodationTypeName: input.requirement.type.name,
              maxGuestsPerUnit: input.requirement.type.maxGuests,
              quantity: input.requirement.quantity,
            },
          ]
        : [],
    },
    stay: {
      startDate: dateText(input.startOffset),
      endDate: dateText(input.endOffset),
      guestCount: input.guestCount,
      numberOfNights:
        input.packageRecord.type === PackageType.OVERNIGHT
          ? input.endOffset - input.startOffset
          : 0,
    },
    contact: {
      firstName: input.guest.firstName,
      lastName: input.guest.lastName,
      email: input.guest.email,
      phone: input.guest.phone,
    },
    specialRequests: null,
    extras: (input.extras ?? []).map((extra) => ({
      id: extra.bookingExtraId,
      name: extra.name,
      pricingMode: extra.pricingMode,
      unitPrice: extra.unitPrice.toFixed(2),
      quantity: extra.quantity,
      subtotal: extra.subtotal.toFixed(2),
      effect: extra.effect,
      earlyCheckInTime: extra.earlyCheckInTime,
    })),
    pricing: {
      chargedEntranceGuestCount: input.chargedGuests ?? 0,
      packageSubtotal: input.packageSubtotal ?? '0.00',
      entranceSubtotal: input.entranceSubtotal ?? '0.00',
      extrasSubtotal: input.extrasSubtotal ?? '0.00',
      totalAmount: input.total,
    },
    policy: { fullPaymentRequired: true, dayTourDailyCapacity: 100 },
  };
}

function bookingRequestData(input: {
  sequence: string;
  status: BookingPaymentRequestStatus;
  rejectionCode?: BookingPaymentRejectionCode;
  paymentOption?: 'FULL' | 'DOWNPAYMENT';
  downpaymentPercentage?: number;
  requiredInitialAmount?: string;
  packageRecord: DemoPackage;
  guest: DemoGuest;
  startOffset: number;
  endOffset: number;
  guestCount: number;
  snapshot: Prisma.InputJsonObject;
  quotedTotal: string;
  total: string;
  amount: string;
  submittedOffset: number;
  reviewedOffset?: number;
  reviewedByUserId?: string;
  rejectionReason?: string;
  reservationId?: string;
  paymentId?: string;
}): Prisma.BookingPaymentRequestCreateInput {
  if (!input.guest.email)
    throw new Error('Client booking fixtures require an email');
  return {
    reference: `PAYREQ-${input.sequence}`,
    status: input.status,
    requiredInitialAmount: decimal(input.requiredInitialAmount ?? input.total),
    amount: decimal(input.amount),
    externalReference: `GCASH-PAYREQ-${input.sequence}`,
    checkoutHold: {
      create: {
        reference: `HOLD-${input.sequence}`,
        status: 'CONVERTED',
        package: { connect: { id: input.packageRecord.id } },
        packageType: input.packageRecord.type,
        startDate: dateAt(input.startOffset),
        endDate: dateAt(input.endOffset),
        guestCount: input.guestCount,
        contactEmail: input.guest.email,
        bookingSnapshot: input.snapshot,
        totalAmount: decimal(input.total),
        paymentOption: input.paymentOption ?? 'FULL',
        downpaymentPercentage: input.downpaymentPercentage ?? 50,
        requiredInitialAmount: decimal(
          input.requiredInitialAmount ?? input.total,
        ),
        createdAt: instant(input.submittedOffset, '08:00'),
        expiresAt: new Date(
          instant(input.submittedOffset, '08:00').getTime() + 10 * 60_000,
        ),
        convertedAt: instant(input.submittedOffset, '08:00'),
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: fingerprint(`hold-${input.sequence}`),
      },
    },
    evidence: {
      create: {
        providerAssetId: `demo-booking-proof-${input.sequence}`,
        publicId: `munimuni/demo/booking-proof-${input.sequence}`,
        format: 'jpg',
        mimeType: 'image/jpeg',
        width: 1080,
        height: 1920,
        sizeBytes: 180_000,
        paymentId: input.paymentId ?? null,
        createdAt: instant(input.submittedOffset, '08:00'),
      },
    },
    rejectionCode:
      input.status === BookingPaymentRequestStatus.REJECTED
        ? (input.rejectionCode ??
          BookingPaymentRejectionCode.PAYMENT_PROOF_INVALID)
        : null,
    submittedAt: instant(input.submittedOffset, '08:00'),
    reviewedAt:
      input.status === BookingPaymentRequestStatus.REJECTED
        ? instant(input.reviewedOffset ?? input.submittedOffset, '10:00')
        : input.reviewedOffset === undefined
          ? null
          : instant(input.reviewedOffset, '10:00'),
    reviewedBy: input.reviewedByUserId
      ? { connect: { id: input.reviewedByUserId } }
      : undefined,
    rejectionReason:
      input.status === BookingPaymentRequestStatus.REJECTED
        ? (input.rejectionReason ??
          `Rejected payment proof: ${input.rejectionCode ?? BookingPaymentRejectionCode.PAYMENT_PROOF_INVALID}`)
        : null,
    reservation: input.reservationId
      ? { connect: { id: input.reservationId } }
      : undefined,
    payment: input.paymentId ? { connect: { id: input.paymentId } } : undefined,
    idempotencyKey: randomUUID(),
    idempotencyFingerprint: fingerprint(`booking-${input.sequence}`),
  };
}

function rentalRateSnapshot(input: {
  serviceOffset: number;
  pricingMode: EquipmentPricingMode;
  price: string;
  intervalMinutes: number | null;
  blocks: number;
  quantity: number;
  amount: string;
  startsAt: Date;
  dueAt: Date;
}): Prisma.InputJsonObject {
  return {
    version: 1,
    timezone: 'Asia/Manila',
    serviceDate: dateText(input.serviceOffset),
    openingTime: '06:00',
    cutoffTime: '17:00',
    pricingMode: input.pricingMode,
    price: input.price,
    intervalMinutes: input.intervalMinutes,
    blocks: input.blocks,
    quantity: input.quantity,
    amount: input.amount,
    startsAt: input.startsAt.toISOString(),
    dueAt: input.dueAt.toISOString(),
  };
}

function decimal(value: string): Prisma.Decimal {
  return value === '0.00' ? MONEY_ZERO : new Prisma.Decimal(value);
}

function fingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function parseDemoBaseDate(
  value = process.env.DEMO_BASE_DATE,
  now = new Date(),
): Date {
  if (value !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
      throw new Error('DEMO_BASE_DATE must use YYYY-MM-DD format');
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value
    )
      throw new Error('DEMO_BASE_DATE must be a valid calendar date');
    return parsed;
  }
  return manilaToday(now);
}

function manilaToday(now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return new Date(Date.UTC(value('year'), value('month') - 1, value('day')));
}

function seedBaseDate(): Date {
  return activeSeedClock?.baseDate ?? parseDemoBaseDate();
}

function seedVolatileNow(): Date {
  return activeSeedClock?.volatileNow ?? new Date();
}

function dateAt(offset: number): Date {
  return new Date(seedBaseDate().getTime() + offset * DAY_MS);
}

function dateText(offset: number): string {
  return dateAt(offset).toISOString().slice(0, 10);
}

function instant(offset: number, time: string): Date {
  return new Date(`${dateText(offset)}T${time}:00+08:00`);
}

export async function seedTestingFixtures(db: Prisma.TransactionClient) {
  const actor = await db.user.findUniqueOrThrow({
    where: { email: 'manager@test.munimuni.local' },
  });
  const employee = await db.user.findUniqueOrThrow({
    where: { email: 'frontdesk@test.munimuni.local' },
  });
  const housekeeper = await db.user.findUniqueOrThrow({
    where: { email: 'housekeeping@test.munimuni.local' },
  });
  const department = await db.staffDepartment.create({
    data: { name: 'Housekeeping', housekeepingEnabled: true },
  });
  await db.staffDepartment.create({
    data: { name: 'Retired Department', active: false },
  });
  const title = await db.staffJobTitle.create({
    data: { name: 'Resort Attendant' },
  });
  await db.staffJobTitle.create({
    data: { name: 'Retired Title', active: false },
  });
  await db.departmentManager.create({
    data: { departmentId: department.id, userId: actor.id },
  });
  const staff = [];
  for (const [index, employmentType] of [
    'REGULAR',
    'PROBATIONARY',
    'CONTRACT',
    'SEASONAL',
    'PART_TIME',
    'PART_TIME',
  ].entries()) {
    const record = await db.staffProfile.create({
      data: {
        employeeNumber: `TEST-${index + 1}`,
        firstName: `Test ${index + 1}`,
        lastName: 'Employee',
        departmentId: department.id,
        jobTitleId: title.id,
        employmentType,
        startDate: dateAt(-365),
        status: index >= 4 ? 'ENDED' : 'ACTIVE',
        endDate: index >= 4 ? dateAt(-30 + (index - 4) * 2) : null,
        userId: index === 0 ? employee.id : index === 1 ? housekeeper.id : null,
      },
    });
    staff.push(record);
    await db.staffHistory.create({
      data: {
        staffId: record.id,
        version: 1,
        actorId: actor.id,
        reason: 'Test profile created',
        snapshot: {
          employeeNumber: record.employeeNumber,
          employmentType,
          status: record.status,
        },
      },
    });
  }
  for (const active of [true, false]) {
    await db.shiftTemplate.create({
      data: {
        name: active ? 'Day shift' : 'Retired night shift',
        startTime: active ? '08:00' : '22:00',
        endTime: active ? '17:00' : '06:00',
        overnight: !active,
        active,
      },
    });
  }
  const today = dateAt(0);
  const day = (offset: number) => dateAt(offset);
  const monday = day(-((today.getUTCDay() + 6) % 7) - 7);
  const roster = await db.dutyRoster.create({
    data: {
      departmentId: department.id,
      weekStart: monday,
      version: 1,
      publishedVersion: 1,
      draft: [],
    },
  });
  for (const [index, outcome] of [
    'PRESENT',
    'ABSENT',
    'EXCUSED',
    'ABSENT',
    'EXCUSED',
    'PRESENT',
  ].entries()) {
    const date = new Date(monday.getTime() + index * 86400000);
    const startsAt = new Date(date.getTime());
    const endsAt = new Date(date.getTime() + 9 * 3600000);
    const duty = await db.staffDuty.create({
      data: {
        staffId: staff[0].id,
        rosterId: roster.id,
        date,
        kind: 'SHIFT',
        startsAt,
        endsAt,
      },
    });
    const attendance = await db.staffAttendance.create({
      data: {
        dutyId: duty.id,
        outcome,
        actualStart: outcome === 'PRESENT' ? startsAt : null,
        actualEnd: outcome === 'PRESENT' ? endsAt : null,
        breakMinutes: outcome === 'PRESENT' ? 60 : 0,
        workedMinutes: outcome === 'PRESENT' ? 480 : 0,
      },
    });
    await db.attendanceRevision.create({
      data: {
        attendanceId: attendance.id,
        version: 1,
        actorId: actor.id,
        reason: 'Test attendance',
        snapshot: { outcome },
      },
    });
    const status = ['APPROVED', 'PENDING', 'REJECTED'][index % 3];
    const correction = await db.attendanceCorrection.create({
      data: {
        attendanceId: attendance.id,
        baseVersion: 1,
        requestedBy: employee.id,
        proposal: {
          outcome: 'PRESENT',
          actualStart: startsAt.toISOString(),
          actualEnd: endsAt.toISOString(),
          breakMinutes: 60,
        },
        reason: 'Test correction',
        status,
        reviewedBy: status === 'PENDING' ? null : actor.id,
        reviewReason: status === 'PENDING' ? null : 'Test review',
      },
    });
    await db.hrisRequestEvent.create({
      data: {
        correctionId: correction.id,
        actorId: actor.id,
        status,
        reason: 'Test correction history',
      },
    });
  }
  await db.staffDuty.create({
    data: {
      staffId: staff[0].id,
      rosterId: roster.id,
      date: new Date(monday.getTime() + 6 * 86400000),
      kind: 'DAY_OFF',
      released: true,
    },
  });
  for (const [index, incomplete] of [false, true].entries()) {
    const date = new Date(monday.getTime() + (7 + index) * 86400000);
    const duty = await db.staffDuty.create({
      data: {
        staffId: staff[0].id,
        rosterId: roster.id,
        date,
        kind: 'SHIFT',
        startsAt: date,
        endsAt: new Date(date.getTime() + 9 * 3600000),
      },
    });
    if (incomplete)
      await db.staffAttendance.create({
        data: { dutyId: duty.id, outcome: 'PRESENT', actualStart: date },
      });
  }
  const duties = await db.staffDuty.findMany({
    where: { rosterId: roster.id },
    orderBy: { date: 'asc' },
  });
  const entries = duties.map((duty) =>
    duty.kind === 'DAY_OFF'
      ? {
          staffId: duty.staffId,
          date: duty.date.toISOString().slice(0, 10),
          kind: 'DAY_OFF',
        }
      : {
          staffId: duty.staffId,
          date: duty.date.toISOString().slice(0, 10),
          kind: 'SHIFT',
          startsAt: duty.startsAt!.toISOString(),
          endsAt: duty.endsAt!.toISOString(),
        },
  );
  await db.dutyRoster.update({
    where: { id: roster.id },
    data: { draft: entries },
  });
  await db.rosterRevision.create({
    data: {
      rosterId: roster.id,
      version: 1,
      actorId: actor.id,
      snapshot: entries,
      reason: 'Test published roster',
    },
  });
  for (const [index, status] of [
    'PENDING',
    'APPROVED',
    'REJECTED',
    'CANCELLED',
    'WITHDRAWN',
    'PENDING',
    'APPROVED',
    'REJECTED',
    'CANCELLED',
    'WITHDRAWN',
  ].entries()) {
    const leave = await db.staffLeave.create({
      data: {
        staffId: staff[0].id,
        from: day(10 + index * 2),
        to: day(10 + index * 2),
        reason: 'Test leave',
        requestedBy: employee.id,
        status,
        reviewedBy: ['APPROVED', 'REJECTED', 'CANCELLED'].includes(status)
          ? actor.id
          : null,
        reviewReason: ['APPROVED', 'REJECTED', 'CANCELLED'].includes(status)
          ? 'Test review'
          : null,
      },
    });
    await db.hrisRequestEvent.create({
      data: {
        leaveId: leave.id,
        actorId: actor.id,
        status,
        reason: 'Test leave history',
      },
    });
  }
  const units = await db.accommodationUnit.findMany({
    where: { status: 'ACTIVE' },
    take: 4,
  });
  const checkedOut = await db.reservation.findFirstOrThrow({
    where: { status: 'CHECKED_OUT' },
  });
  const postCheckoutTaskType = await db.housekeepingTaskType.findUnique({
    where: { code: 'POST_CHECKOUT' },
    select: { id: true },
  });
  const tasks: Array<{ id: string; accommodationUnitId: string }> = [];
  for (const [index, status] of [
    'PENDING',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED',
  ].entries()) {
    tasks.push(
      await db.housekeepingTask.create({
        data: {
          accommodationUnitId: units[index % units.length].id,
          createdByUserId: actor.id,
          assignedToStaffId: staff[1].id,
          status: status as
            'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED',
          source: index === 2 ? 'CHECKOUT' : 'MANUAL',
          taskTypeId: index === 2 ? postCheckoutTaskType?.id : null,
          reservationId: index === 2 ? checkedOut.id : null,
          priority: (['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const)[index],
          notes: `Test ${status.toLowerCase()} task`,
          startedAt: ['IN_PROGRESS', 'COMPLETED'].includes(status)
            ? day(-1)
            : null,
          startedByUserId: ['IN_PROGRESS', 'COMPLETED'].includes(status)
            ? actor.id
            : null,
          completedAt: status === 'COMPLETED' ? today : null,
          completedByUserId: status === 'COMPLETED' ? actor.id : null,
          cancelledAt: status === 'CANCELLED' ? today : null,
          cancelledByUserId: status === 'CANCELLED' ? actor.id : null,
          cancellationReason:
            status === 'CANCELLED' ? 'Duplicate test task' : null,
        },
      }),
    );
  }
  for (const [index, status] of [
    'PENDING',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED',
  ].entries()) {
    await db.housekeepingTask.create({
      data: {
        accommodationUnitId: units[(index + 1) % units.length].id,
        createdByUserId: actor.id,
        assignedToStaffId: staff[1].id,
        status: status as 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED',
        source: 'MANUAL',
        priority: 'NORMAL',
        notes: `Presentation ${status.toLowerCase()} task`,
        startedAt: ['IN_PROGRESS', 'COMPLETED'].includes(status)
          ? day(-2)
          : null,
        startedByUserId: ['IN_PROGRESS', 'COMPLETED'].includes(status)
          ? actor.id
          : null,
        completedAt: status === 'COMPLETED' ? today : null,
        completedByUserId: status === 'COMPLETED' ? actor.id : null,
        cancelledAt: status === 'CANCELLED' ? today : null,
        cancelledByUserId: status === 'CANCELLED' ? actor.id : null,
        cancellationReason:
          status === 'CANCELLED' ? 'Presentation duplicate task' : null,
      },
    });
  }
  const pieceUnit = await db.housekeepingMaterialUnit.findUnique({
    where: { code: 'PIECE' },
    select: { id: true },
  });
  const literUnit = await db.housekeepingMaterialUnit.findUnique({
    where: { code: 'LITER' },
    select: { id: true },
  });
  const bottleUnit = await db.housekeepingMaterialUnit.findUnique({
    where: { code: 'BOTTLE' },
    select: { id: true },
  });
  if (!pieceUnit || !literUnit || !bottleUnit)
    throw new Error('Housekeeping material unit seed is incomplete');
  const material = await db.housekeepingMaterial.create({
    data: {
      sku: 'TEST-TOWEL',
      name: 'Test Towels',
      kind: 'REUSABLE',
      purpose: 'LINEN',
      unitId: pieceUnit.id,
      lowStockThreshold: '5',
    },
  });
  const consumable = await db.housekeepingMaterial.create({
    data: {
      sku: 'TEST-DETERGENT',
      name: 'Test Detergent',
      kind: 'CONSUMABLE',
      purpose: 'WORK_SUPPLY',
      unitId: literUnit.id,
      lowStockThreshold: '2',
    },
  });
  await db.housekeepingMaterial.create({
    data: {
      sku: 'TEST-SOAP',
      name: 'Retired Soap',
      kind: 'CONSUMABLE',
      status: 'INACTIVE',
      unitId: bottleUnit.id,
    },
  });
  await db.housekeepingMaterial.create({
    data: {
      sku: 'TEST-OLD-SHAMPOO',
      name: 'Retired Shampoo',
      kind: 'CONSUMABLE',
      purpose: 'WORK_SUPPLY',
      status: 'INACTIVE',
      unitId: bottleUnit.id,
    },
  });
  const postCheckoutTemplateTaskType =
    await db.housekeepingTaskType.findUniqueOrThrow({
      where: { code: 'POST_CHECKOUT' },
      select: { id: true },
    });
  const routineCleaningTaskType =
    await db.housekeepingTaskType.findUniqueOrThrow({
      where: { code: 'ROUTINE_CLEANING' },
      select: { id: true },
    });
  await db.housekeepingTaskTypeMaterial.createMany({
    data: [
      {
        taskTypeId: postCheckoutTemplateTaskType.id,
        materialId: material.id,
        quantity: '2',
      },
      {
        taskTypeId: postCheckoutTemplateTaskType.id,
        materialId: consumable.id,
        quantity: '1',
      },
      {
        taskTypeId: routineCleaningTaskType.id,
        materialId: consumable.id,
        quantity: '0.5',
      },
    ],
  });
  await db.housekeepingTaskMaterialRequirement.create({
    data: {
      taskId: tasks[1].id,
      materialId: material.id,
      quantity: '6',
    },
  });
  await db.housekeepingTaskOperation.create({
    data: {
      taskId: tasks[1].id,
      operationKey: randomUUID(),
      action: 'START',
      intentFingerprint:
        '0000000000000000000000000000000000000000000000000000000000000000',
      actorUserId: actor.id,
    },
  });
  await db.housekeepingTaskOperation.createMany({
    data: [
      {
        taskId: tasks[1].id,
        operationKey: randomUUID(),
        action: 'COMPLETE',
        intentFingerprint:
          '1111111111111111111111111111111111111111111111111111111111111111',
        actorUserId: actor.id,
      },
      {
        taskId: tasks[1].id,
        operationKey: randomUUID(),
        action: 'CANCEL',
        intentFingerprint:
          '2222222222222222222222222222222222222222222222222222222222222222',
        actorUserId: actor.id,
      },
    ],
  });
  await db.accommodationTypeMaterialStandard.create({
    data: {
      accommodationTypeId: units[0].accommodationTypeId,
      materialId: material.id,
      unitId: pieceUnit.id,
      quantity: '4',
    },
  });
  // Use the production service so opening balances and history reconcile.
  const inventory = new HousekeepingInventoryService(
    {} as never,
    new AuditService(db as never),
  );
  const stockroom = await inventory.locationFor(db, 'STOCKROOM');
  const room = await inventory.locationFor(
    db,
    'ROOM',
    tasks[1].accommodationUnitId,
  );
  const laundry = await inventory.locationFor(db, 'LAUNDRY');
  const maintenance = await inventory.locationFor(db, 'MAINTENANCE');
  const general = await inventory.locationFor(db, 'GENERAL_USE');
  const seedActor = { sub: actor.id, role: 'ADMIN' } as Parameters<
    typeof inventory.createMovement
  >[0];
  async function seedMaterialMovement(
    materialId: string,
    type: Prisma.HousekeepingMaterialMovementCreateInput['type'],
    quantity: string,
    sourceLocationId?: string,
    destinationLocationId?: string,
    taskId?: string,
  ) {
    return inventory.createMovement(
      seedActor,
      {
        type,
        idempotencyKey: randomUUID(),
        sourceLocationId,
        destinationLocationId,
        housekeepingTaskId: taskId,
        reason: 'Development seed stock movement',
        lines: [{ materialId, quantity }],
      },
      {},
      db,
    );
  }
  await seedMaterialMovement(material.id, 'STOCK_IN', '20');
  await seedMaterialMovement(
    material.id,
    'ISSUE',
    '2',
    stockroom.id,
    room.id,
    tasks[1].id,
  );
  await seedMaterialMovement(
    material.id,
    'ISSUE',
    '4',
    stockroom.id,
    room.id,
    tasks[1].id,
  );
  await seedMaterialMovement(
    material.id,
    'TRANSFER',
    '4',
    room.id,
    laundry.id,
    tasks[1].id,
  );
  await seedMaterialMovement(
    material.id,
    'TRANSFER',
    '1',
    laundry.id,
    maintenance.id,
  );
  await seedMaterialMovement(material.id, 'RETURN_TO_STOCK', '1', laundry.id);
  await seedMaterialMovement(material.id, 'DISPOSE', '1', maintenance.id);
  await seedMaterialMovement(material.id, 'ADJUSTMENT_IN', '2');
  await seedMaterialMovement(material.id, 'ADJUSTMENT_OUT', '1');
  const seededAllocation =
    await db.housekeepingTaskMaterialAllocation.findFirstOrThrow({
      where: {
        housekeepingTaskId: tasks[1].id,
        materialId: material.id,
        locationId: room.id,
      },
    });
  await db.housekeepingTaskDisposition.create({
    data: {
      housekeepingTaskId: tasks[1].id,
      sourceAllocationId: seededAllocation.id,
      materialId: material.id,
      type: 'KEEP_IN_ROOM',
      quantity: '1',
      createdByUserId: actor.id,
    },
  });
  await db.housekeepingTaskDisposition.createMany({
    data: [
      {
        housekeepingTaskId: tasks[1].id,
        sourceAllocationId: seededAllocation.id,
        materialId: material.id,
        type: 'CONSUME',
        quantity: '0.001',
        createdByUserId: actor.id,
      },
      {
        housekeepingTaskId: tasks[1].id,
        sourceAllocationId: seededAllocation.id,
        materialId: material.id,
        type: 'RETURN_TO_STOCK',
        quantity: '0.001',
        createdByUserId: actor.id,
      },
      {
        housekeepingTaskId: tasks[1].id,
        sourceAllocationId: seededAllocation.id,
        materialId: material.id,
        type: 'TRANSFER',
        quantity: '0.001',
        destinationLocation: 'LAUNDRY',
        createdByUserId: actor.id,
      },
      {
        housekeepingTaskId: tasks[1].id,
        sourceAllocationId: seededAllocation.id,
        materialId: material.id,
        type: 'DISPOSE',
        quantity: '0.001',
        reason: 'Development seed damage',
        createdByUserId: actor.id,
      },
    ],
  });
  await seedMaterialMovement(consumable.id, 'STOCK_IN', '10');
  await seedMaterialMovement(
    consumable.id,
    'ISSUE',
    '10',
    stockroom.id,
    general.id,
  );
  await seedMaterialMovement(consumable.id, 'CONSUME', '6', general.id);
  await seedMaterialMovement(consumable.id, 'RETURN_TO_STOCK', '4', general.id);
  for (const [index, unit] of units.slice(0, 2).entries()) {
    await db.reservationRoomMaterialInspection.create({
      data: {
        reservationId: checkedOut.id,
        accommodationUnitId: unit.id,
        inspectedByUserId: actor.id,
        inspectedAt: instant(-3 + index, '15:00'),
        lines: {
          create: [
            {
              materialId: material.id,
              usableQuantity: index ? '3' : '4',
              damagedQuantity: index ? '1' : '0',
              missingQuantity: '0',
              note: index ? 'One towel needs replacement' : null,
            },
            {
              materialId: consumable.id,
              usableQuantity: '1',
              damagedQuantity: '0',
              missingQuantity: '0',
              note: null,
            },
          ],
        },
      },
    });
  }
  const reservation = await db.reservation.findFirstOrThrow({
    where: { status: 'CHECKED_IN' },
  });
  const charge = await db.reservationAdditionalCharge.create({
    data: {
      reservationId: reservation.id,
      name: 'Test additional towel',
      quantity: 1,
      unitPrice: '100',
      subtotal: '100',
      recordedByUserId: actor.id,
    },
  });
  await db.payment.create({
    data: {
      reference: 'PAY-TEST-ADDITIONAL',
      reservationId: reservation.id,
      additionalChargeId: charge.id,
      purpose: 'RESERVATION_ADDITIONAL',
      amount: '100',
      method: 'CARD',
      receivedAt: instant(0, '11:00'),
      recordedByUserId: actor.id,
    },
  });
  const submission = await db.paymentSubmission.findFirstOrThrow({
    where: { status: 'REJECTED' },
    include: { evidence: true },
  });
  const {
    id: submissionId,
    evidence: submissionEvidence,
    ...proof
  } = submission;
  if (!submissionEvidence)
    throw new Error('Testing submission evidence is missing');
  void submissionId;
  await db.paymentSubmission.create({
    data: {
      ...proof,
      status: 'SUPERSEDED',
      evidence: {
        create: {
          providerAssetId: 'test-superseded-proof',
          publicId: 'munimuni/demo/superseded-proof',
          format: submissionEvidence.format,
          mimeType: submissionEvidence.mimeType,
          width: submissionEvidence.width,
          height: submissionEvidence.height,
          sizeBytes: submissionEvidence.sizeBytes,
        },
      },
    },
  });
  await db.paymentSubmission.create({
    data: {
      ...proof,
      externalReference: 'DEMO-SUPERSEDED-2',
      status: 'SUPERSEDED',
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: createHash('sha256')
        .update('test-superseded-proof-2')
        .digest('hex'),
      evidence: {
        create: {
          providerAssetId: 'test-superseded-proof-2',
          publicId: 'munimuni/demo/superseded-proof-2',
          format: submissionEvidence.format,
          mimeType: submissionEvidence.mimeType,
          width: submissionEvidence.width,
          height: submissionEvidence.height,
          sizeBytes: submissionEvidence.sizeBytes,
        },
      },
    },
  });
  const equipment = await db.equipmentType.findFirstOrThrow({
    where: { trackingMode: 'INDIVIDUAL' },
  });
  const asset = await db.equipmentAsset.findFirstOrThrow({
    where: { equipmentTypeId: equipment.id, status: 'AVAILABLE' },
  });
  const fingerprint = (key: string) =>
    createHash('sha256').update(key).digest('hex');
  const issuedAt = new Date(today.getTime() - 3600000);
  const dueAt = new Date(today.getTime() + 3600000);
  const rental = await db.equipmentRental.create({
    data: {
      reference: 'RENT-TEST-OCCUPIED',
      reservationId: reservation.id,
      equipmentTypeId: equipment.id,
      equipmentTypeName: equipment.name,
      trackingMode: 'INDIVIDUAL',
      quantity: 1,
      serviceDate: today,
      openingTime: '06:00',
      cutoffTime: '17:00',
      issuedAt,
      dueAt,
      issuedByUserId: actor.id,
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('test-occupied-rental'),
    },
  });
  await db.equipmentRentalAssetAssignment.create({
    data: {
      rentalId: rental.id,
      equipmentAssetId: asset.id,
      equipmentTypeId: equipment.id,
    },
  });
  await db.equipmentRentalAssetOccupancy.create({
    data: {
      rentalId: rental.id,
      equipmentAssetId: asset.id,
      occupiedAt: issuedAt,
    },
  });
  const initial = await db.equipmentRentalCharge.findFirstOrThrow({
    where: { kind: 'INITIAL', rental: { trackingMode: 'INDIVIDUAL' } },
  });
  for (const kind of ['INITIAL', 'EXTENSION'] as const) {
    await db.equipmentRentalCharge.create({
      data: {
        rentalId: rental.id,
        kind,
        amount: '350',
        rateSnapshot: {
          ...(initial.rateSnapshot as Prisma.InputJsonObject),
          serviceDate: today.toISOString().slice(0, 10),
          blocks: 1,
          startsAt: new Date(
            issuedAt.getTime() + (kind === 'EXTENSION' ? 3600000 : 0),
          ).toISOString(),
          dueAt: new Date(
            issuedAt.getTime() + (kind === 'EXTENSION' ? 7200000 : 3600000),
          ).toISOString(),
          quantity: 1,
          amount: '350.00',
        },
        recordedByUserId: actor.id,
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: fingerprint(kind),
      },
    });
  }
  const rentalLedger = await db.payment.create({
    data: {
      reference: 'PAY-TEST-RENTAL',
      equipmentRentalId: rental.id,
      purpose: 'EQUIPMENT_RENTAL',
      amount: '700',
      method: 'BANK_TRANSFER',
      receivedAt: issuedAt,
      recordedByUserId: actor.id,
    },
  });
  await db.equipmentRentalPayment.create({
    data: {
      reference: 'RPAY-TEST-OCCUPIED',
      rentalId: rental.id,
      ledgerPaymentId: rentalLedger.id,
      amount: '700',
      method: 'BANK_TRANSFER',
      receivedAt: issuedAt,
      recordedByUserId: actor.id,
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('test-rental-payment'),
    },
  });
  const returnedQuantityType = await db.equipmentType.findFirstOrThrow({
    where: { trackingMode: 'QUANTITY', status: 'ACTIVE' },
  });
  await db.equipmentRental.create({
    data: {
      reference: 'RENT-TEST-RETURNED',
      reservationId: checkedOut.id,
      equipmentTypeId: returnedQuantityType.id,
      equipmentTypeName: returnedQuantityType.name,
      trackingMode: 'QUANTITY',
      quantity: 2,
      returnedQuantity: 2,
      status: 'RETURNED',
      serviceDate: dateAt(-2),
      openingTime: '06:00',
      cutoffTime: '17:00',
      issuedAt: instant(-2, '07:00'),
      dueAt: instant(-2, '10:00'),
      returnedAt: instant(-2, '09:45'),
      issuedByUserId: actor.id,
      returnedByUserId: actor.id,
      returnIdempotencyKey: randomUUID(),
      returnIdempotencyFingerprint: fingerprint('test-returned-rental-return'),
      returnAssessment: {
        damagedQuantity: 0,
        note: 'All quantity-tracked equipment returned in good condition',
      },
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('test-returned-rental'),
    },
  });
  await db.payment.create({
    data: {
      reference: 'PAY-TEST-BALANCE',
      reservationId: reservation.id,
      purpose: 'RESERVATION_BALANCE',
      amount: '50',
      method: 'OTHER',
      receivedAt: instant(0, '11:30'),
      recordedByUserId: actor.id,
      voidedAt: instant(0, '11:45'),
      voidedByUserId: actor.id,
      voidReason: 'Test corrected balance payment',
    },
  });
  await db.equipmentAsset.create({
    data: {
      equipmentTypeId: equipment.id,
      code: 'TEST-MAINTENANCE',
      condition: 'GOOD',
      status: 'MAINTENANCE',
    },
  });
  for (const pricingMode of ['PER_DAY', 'PER_INTERVAL'] as const) {
    await db.equipmentType.create({
      data: {
        name: `Test ${pricingMode}`,
        trackingMode: 'QUANTITY',
        totalQuantity: 5,
        unavailableQuantity: 0,
        rentalPrice: '100',
        pricingMode,
        rentalIntervalMinutes: pricingMode === 'PER_INTERVAL' ? 30 : null,
        status: 'ACTIVE',
      },
    });
  }
  await db.passwordRecovery.create({
    data: {
      userId: employee.id,
      challengeId: randomUUID(),
      lastSentAt: instant(-2, '09:00'),
      windowStartedAt: instant(-2, '09:00'),
      sendCount: 0,
      failedAttempts: 0,
    },
  });
  await seedNotificationFixtures(db, reservation.id, employee.id);
}

export async function seedWalkInFixtures(
  db: Prisma.TransactionClient,
): Promise<void> {
  if (process.env.NODE_ENV === 'production')
    throw new Error('Walk-in fixtures are development-only');
  const actor = await db.user.findUniqueOrThrow({
    where: { email: 'frontdesk@test.munimuni.local' },
    select: { id: true },
  });
  const settings = await db.resortSetting.findUniqueOrThrow({
    where: { id: 1 },
  });
  const start = dateAt(0);
  const end = dateAt(1);
  for (const [index, scenario] of [
    {
      slug: 'basic-day-tour',
      method: 'CASH' as const,
      email: null,
      evidence: false,
      occupants: false,
      extras: false,
    },
    {
      slug: 'basic-day-tour',
      method: 'E_WALLET' as const,
      email: 'walk-in-evidence@test.munimuni.local',
      evidence: true,
      occupants: false,
      extras: true,
    },
    {
      slug: 'basic-day-tour',
      method: 'BANK_TRANSFER' as const,
      email: 'walk-in-reference@test.munimuni.local',
      evidence: false,
      occupants: true,
      extras: false,
    },
    {
      slug: 'family-overnight-escape',
      method: 'CASH' as const,
      email: null,
      evidence: false,
      occupants: false,
      extras: false,
    },
  ].entries()) {
    const sequence = String(index + 1);
    const bookingReference = `MUNI-F10000000000000${sequence}`;
    const existing = await db.reservation.findUnique({
      where: { bookingReference },
      select: { bookingType: true },
    });
    if (existing) {
      if (existing.bookingType !== 'WALK_IN')
        throw new Error('Walk-in fixture reference is already in use');
      continue;
    }
    const pkg = await db.package.findUniqueOrThrow({
      where: { slug: scenario.slug },
      include: {
        inclusions: true,
        requirements: { include: { accommodationType: true } },
      },
    });
    const overnight = pkg.type === 'OVERNIGHT';
    const count = overnight ? 4 : 2;
    const entrance = overnight ? null : pkg.basePrice;
    const packageSubtotal = overnight ? pkg.basePrice : new Prisma.Decimal(0);
    const entranceSubtotal = (entrance ?? new Prisma.Decimal(0)).mul(count);
    const extra = scenario.extras
      ? await db.bookingExtra.findUniqueOrThrow({ where: { slug: 'corkage' } })
      : null;
    const extrasSubtotal = extra?.price ?? new Prisma.Decimal(0);
    const total = packageSubtotal.add(entranceSubtotal).add(extrasSubtotal);
    const guest = await db.guestProfile.upsert({
      where: { id: `b8100000-0000-4000-8000-00000000000${sequence}` },
      update: {},
      create: {
        id: `b8100000-0000-4000-8000-00000000000${sequence}`,
        firstName: `Walk-in ${sequence}`,
        lastName: 'Fixture',
        email: scenario.email,
        phone: `+63917000000${sequence}`,
      },
    });
    const reservation = await db.reservation.create({
      data: {
        bookingReference,
        bookingType: 'WALK_IN',
        status: 'CONFIRMED',
        confirmedAt: instant(0, '09:00'),
        guestProfileId: guest.id,
        packageId: pkg.id,
        packageName: pkg.name,
        packageType: pkg.type,
        pricingMode: pkg.pricingMode,
        startDate: start,
        endDate: end,
        guestCount: count,
        contactFirstName: guest.firstName,
        contactLastName: guest.lastName,
        contactEmail: scenario.email,
        contactPhone: guest.phone,
        packageBasePrice: overnight ? pkg.basePrice : null,
        entrancePricePerGuest: entrance,
        chargedEntranceGuestCount: overnight ? 0 : count,
        includedGuests: pkg.includedGuests,
        packageSubtotal,
        entranceSubtotal,
        extrasSubtotal,
        totalAmount: total,
        paymentOption: 'FULL',
        depositPercentage: 100,
        requiredDepositAmount: total,
        checkInTime: overnight
          ? settings.overnightCheckInTime
          : settings.dayTourCheckInTime,
        checkOutTime: overnight
          ? settings.overnightCheckOutTime
          : settings.dayTourCheckOutTime,
        inclusions: {
          create: pkg.inclusions.map((item) => ({
            text: item.text,
            position: item.position,
          })),
        },
        extras: extra
          ? {
              create: {
                bookingExtraId: extra.id,
                name: extra.name,
                pricingMode: extra.pricingMode,
                unitPrice: extra.price,
                quantity: 1,
                subtotal: extra.price,
                effect: extra.effect,
                earlyCheckInTime: extra.earlyCheckInTime,
                position: 0,
              },
            }
          : undefined,
        accommodationRequirements: {
          create: pkg.requirements.map((item) => ({
            accommodationTypeId: item.accommodationTypeId,
            accommodationTypeName: item.accommodationType.name,
            maxGuestsPerUnit: item.accommodationType.maxGuests,
            quantity: item.quantity,
          })),
        },
        occupants: scenario.occupants
          ? {
              create: Array.from({ length: count }, (_, position) => ({
                position,
                firstName: `Walk-in guest ${position + 1}`,
                lastName: 'Fixture',
                category: 'ADULT' as const,
              })),
            }
          : undefined,
      },
      include: { accommodationRequirements: true },
    });
    for (const requirement of reservation.accommodationRequirements) {
      const candidates = await db.accommodationUnit.findMany({
        where: {
          accommodationTypeId: requirement.accommodationTypeId,
          status: 'ACTIVE',
          activeOccupancy: null,
          reservationAssignments: {
            none: {
              blocksAvailability: true,
              startDate: { lt: end },
              endDate: { gt: start },
            },
          },
        },
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
        take: requirement.quantity,
      });
      if (candidates.length !== requirement.quantity)
        throw new Error('Walk-in fixtures require free matching units');
      await db.reservationUnitAssignment.createMany({
        data: candidates.map((unit) => ({
          reservationRequirementId: requirement.id,
          accommodationUnitId: unit.id,
          startDate: start,
          endDate: end,
          blocksAvailability: true,
        })),
      });
    }
    const payment = await db.payment.create({
      data: {
        reference: `PAY-SEED-WALK-IN-${sequence}`,
        reservationId: reservation.id,
        amount: total,
        purpose: 'RESERVATION_INITIAL',
        method: scenario.method,
        externalReference:
          scenario.method === 'CASH'
            ? null
            : `SEED-WALK-IN-TRANSFER-${sequence}`,
        recordedByUserId: actor.id,
        receivedAt: instant(0, '09:15'),
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: createHash('sha256')
          .update(`seed-walk-in-${sequence}`)
          .digest('hex'),
        evidence: scenario.evidence
          ? {
              create: {
                providerAssetId: `demo-walk-in-proof-${sequence}`,
                publicId: `munimuni/demo/walk-in-proof-${sequence}`,
                format: 'png',
                mimeType: 'image/png',
                width: 1080,
                height: 1920,
                sizeBytes: 180000,
              },
            }
          : undefined,
      },
    });
    await db.auditLog.create({
      data: {
        actorUserId: actor.id,
        action: 'RESERVATION_CREATED',
        targetType: 'RESERVATION',
        targetId: reservation.id,
        details: {
          bookingType: 'WALK_IN',
          paymentId: payment.id,
          fixture: true,
        },
      },
    });
  }
}

export async function seedNotificationFixtures(
  db: Prisma.TransactionClient,
  reservationId: string,
  userId: string,
) {
  if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
    throw new Error('Notification fixtures require development or test mode');
  const createdAt = instant(-2, '09:00');
  for (const [index, status] of [
    'PENDING',
    'SENDING',
    'ACCEPTED',
    'FAILED',
    'PENDING',
    'SENDING',
    'ACCEPTED',
    'FAILED',
  ].entries()) {
    await db.notificationEvent.create({
      data: {
        deduplicationKey: `fixture:notification:${status}:${index + 1}`,
        type: 'BOOKING_CONFIRMED',
        resourceType: 'RESERVATION',
        resourceId: reservationId,
        title: 'Test booking notification',
        message: 'Development fixture. No live email is sent.',
        createdAt,
        inbox: {
          create: {
            userId,
            requiredPermission: 'reservations:read',
            readAt: index % 2 ? instant(-1, '09:00') : null,
            createdAt,
          },
        },
        delivery: {
          create: {
            recipient: 'guest@example.invalid',
            sender: 'notifications@example.invalid',
            subject: 'Test notification fixture',
            body: 'Expired development fixture. Never send.',
            status,
            attempts: status === 'PENDING' ? 0 : status === 'FAILED' ? 6 : 1,
            createdAt,
            nextAttemptAt: createdAt,
            leaseId: status === 'SENDING' ? randomUUID() : null,
            leaseUntil: status === 'SENDING' ? createdAt : null,
            acceptedAt:
              status === 'ACCEPTED'
                ? new Date(createdAt.getTime() + 1000)
                : null,
          },
        },
      },
    });
  }
}

async function seedBookingChangeFixtures(tx: Prisma.TransactionClient) {
  const reservation = await tx.reservation.findFirstOrThrow({
    where: { status: 'CANCELLED' },
    include: {
      inclusions: true,
      accommodationRequirements: true,
      extras: true,
    },
  });
  const expired = instant(-2, '09:00');
  const amendmentProposal: Prisma.InputJsonObject = {
    version: 3,
    schedule: {
      checkInTime: reservation.checkInTime,
      checkOutTime: reservation.checkOutTime,
    },
    package: {
      id: reservation.packageId,
      name: reservation.packageName,
      type: reservation.packageType,
      pricingMode: reservation.pricingMode,
      basePrice: reservation.packageBasePrice?.toFixed(2) ?? null,
      entrancePricePerGuest:
        reservation.entrancePricePerGuest?.toFixed(2) ?? null,
      includedGuests: reservation.includedGuests,
      inclusions: reservation.inclusions.map((inclusion) => ({
        text: inclusion.text,
        position: inclusion.position,
      })),
      accommodationRequirements: reservation.accommodationRequirements.map(
        (requirement) => ({
          accommodationTypeId: requirement.accommodationTypeId,
          accommodationTypeName: requirement.accommodationTypeName,
          maxGuestsPerUnit: requirement.maxGuestsPerUnit,
          quantity: requirement.quantity,
        }),
      ),
    },
    stay: {
      startDate: reservation.startDate.toISOString().slice(0, 10),
      endDate: reservation.endDate.toISOString().slice(0, 10),
      guestCount: reservation.guestCount,
      numberOfNights:
        reservation.packageType === 'OVERNIGHT'
          ? Math.round(
              (reservation.endDate.getTime() -
                reservation.startDate.getTime()) /
                86400000,
            )
          : 0,
    },
    contact: {
      firstName: reservation.contactFirstName,
      lastName: reservation.contactLastName,
      email: reservation.contactEmail,
      phone: reservation.contactPhone,
    },
    specialRequests: reservation.specialRequests,
    extras: reservation.extras.map((extra) => ({
      id: extra.bookingExtraId,
      name: extra.name,
      pricingMode: extra.pricingMode,
      unitPrice: extra.unitPrice.toFixed(2),
      quantity: extra.quantity,
      subtotal: extra.subtotal.toFixed(2),
      effect: extra.effect,
      earlyCheckInTime: extra.earlyCheckInTime,
    })),
    pricing: {
      chargedEntranceGuestCount: reservation.chargedEntranceGuestCount,
      packageSubtotal: reservation.packageSubtotal.toFixed(2),
      entranceSubtotal: reservation.entranceSubtotal.toFixed(2),
      extrasSubtotal: reservation.extrasSubtotal.toFixed(2),
      totalAmount: reservation.totalAmount.toFixed(2),
    },
    policy: { fullPaymentRequired: true, dayTourDailyCapacity: 100 },
  };
  const change = await tx.bookingChange.create({
    data: {
      reservationId: reservation.id,
      kind: 'CANCELLATION',
      status: 'APPROVED',
      source: 'STAFF',
      bookingVersion: 0,
      proposal: {},
      internalReason: 'Development cancellation fixture',
      guestMessage: 'Development cancellation fixture',
      idempotencyKey: randomUUID(),
      fingerprint: '0'.repeat(64),
      createdAt: expired,
      decidedAt: expired,
    },
  });
  await tx.bookingRevision.create({
    data: {
      reservationId: reservation.id,
      version: 0,
      source: 'INITIAL',
      reason: 'Development initial snapshot',
      before: { bookingReference: reservation.bookingReference },
      after: { bookingReference: reservation.bookingReference },
    },
  });
  await tx.bookingFinancialAdjustment.create({
    data: {
      reservationId: reservation.id,
      changeId: change.id,
      amount: reservation.totalAmount.negated(),
      kind: 'CANCELLATION_SETTLEMENT',
      reason: 'Development cancelled balance',
    },
  });
  await tx.bookingSettlement.create({
    data: {
      reservationId: reservation.id,
      changeId: change.id,
      agreedAmount: '0.00',
      retainedFee: '0.00',
      reason: 'Development settlement',
    },
  });
  await tx.bookingChangePreview.create({
    data: {
      reservationId: reservation.id,
      tokenHash: createHash('sha256').update(randomUUID()).digest('hex'),
      bookingVersion: 0,
      kind: 'AMENDMENT',
      proposal: amendmentProposal,
      guest: false,
      refundTiming: 'CHECK_IN_DAY',
      expiresAt: expired,
    },
  });
  await tx.bookingChange.create({
    data: {
      reservationId: reservation.id,
      kind: 'AMENDMENT',
      status: 'EXPIRED',
      source: 'STAFF',
      bookingVersion: 0,
      proposal: amendmentProposal,
      refundTiming: 'NOW',
      internalReason: 'Development expired amendment fixture',
      idempotencyKey: randomUUID(),
      fingerprint: createHash('sha256').update(randomUUID()).digest('hex'),
      createdAt: expired,
      decidedAt: expired,
    },
  });
  const changeReservations = await tx.reservation.findMany({
    where: {
      id: { not: reservation.id },
      changes: {
        none: { status: { in: ['PENDING', 'AWAITING_CONTACT'] } },
      },
    },
    select: { id: true },
    orderBy: { bookingReference: 'asc' },
    take: 6,
  });
  if (changeReservations.length < 6)
    throw new Error('Booking change fixtures require six reservations');
  let openReservationIndex = 0;
  for (const [index, status] of [
    'PENDING',
    'AWAITING_CONTACT',
    'AWAITING_PAYMENT',
    'REJECTED',
    'WITHDRAWN',
    'SUPERSEDED',
    'APPROVED',
    'EXPIRED',
    'PENDING',
    'AWAITING_CONTACT',
    'AWAITING_PAYMENT',
    'REJECTED',
    'WITHDRAWN',
    'SUPERSEDED',
    'APPROVED',
    'EXPIRED',
  ].entries()) {
    const terminal = ['APPROVED', 'REJECTED', 'EXPIRED'].includes(status);
    const targetReservationId = [
      'PENDING',
      'AWAITING_CONTACT',
      'AWAITING_PAYMENT',
    ].includes(status)
      ? changeReservations[openReservationIndex++].id
      : changeReservations[index % 6].id;
    await tx.bookingChange.create({
      data: {
        reservationId: targetReservationId,
        kind: status === 'AWAITING_CONTACT' ? 'REVISION_HOLD' : 'AMENDMENT',
        status,
        source: index % 2 ? 'GUEST' : 'STAFF',
        bookingVersion: index + 1,
        proposal: amendmentProposal,
        paymentOption: status === 'AWAITING_PAYMENT' ? 'FULL' : null,
        paymentRequiredAmount: status === 'AWAITING_PAYMENT' ? '500.00' : null,
        paymentFullAmount: status === 'AWAITING_PAYMENT' ? '500.00' : null,
        paymentDueAt:
          status === 'AWAITING_PAYMENT' ? instant(1, '12:00') : null,
        approvedAt: status === 'APPROVED' ? instant(-1, '10:00') : null,
        approvedByUserId:
          status === 'APPROVED' ? reservation.checkedOutByUserId : null,
        guestReason: index % 2 ? 'Presentation guest request' : null,
        internalReason: `Presentation ${status.toLowerCase()} change`,
        guestMessage: 'Presentation fixture booking change',
        idempotencyKey: randomUUID(),
        fingerprint: createHash('sha256')
          .update(`presentation-booking-change-${index}`)
          .digest('hex'),
        createdAt: instant(-6 + index, '09:00'),
        decidedAt: terminal ? instant(-5 + index, '10:00') : null,
      },
    });
  }
  await tx.bookingManagement.create({
    data: {
      reservationId: reservation.id,
      email: 'expired@example.invalid',
      challengeId: randomUUID(),
      otpHash: null,
      otpExpiresAt: expired,
      delivered: false,
      tokenHash: null,
      tokenExpiresAt: null,
      windowStartedAt: expired,
      lastSentAt: expired,
      sendCount: 1,
      failedAttempts: 0,
    },
  });
}
