import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readdir, readFile } from 'node:fs/promises';
import { Pool, neonConfig } from '@neondatabase/serverless';

// Explicit opt-in: this creates and removes ONLY its own synthetic test schema.
assert(
  process.argv.includes('--development'),
  'Requires --development and a development DIRECT_URL',
);
assert(process.env.DIRECT_URL, 'DIRECT_URL is required');
const require = createRequire(import.meta.url);
const { PrismaClient } = require('../dist/generated/prisma/client.js');
const { PrismaNeon } = require('@prisma/adapter-neon');
const { AuditService } = require('../dist/audit/audit.service.js');
const { SettingsService } = require('../dist/settings/settings.service.js');
const {
  EquipmentRentalsService,
} = require('../dist/equipment-rentals/equipment-rentals.service.js');
const {
  EquipmentRentalOperationsService,
} = require('../dist/equipment-rentals/equipment-rental-operations.service.js');
const {
  IssueEquipmentRentalDto,
  ReturnEquipmentRentalDto,
  ExtendEquipmentRentalDto,
} = require('../dist/equipment-rentals/dto/equipment-rentals.dto.js');
neonConfig.webSocketConstructor = WebSocket;
const schema = `rental_verify_${randomUUID().replaceAll('-', '')}`;
assert(/^rental_verify_[a-f0-9]{32}$/.test(schema));
const admin = new Pool({ connectionString: process.env.DIRECT_URL });
let db,
  created = false;
const results = [];
const RealDate = Date;
const day = new RealDate().toISOString().slice(0, 10);
const fixed = new RealDate(`${day}T02:00:00Z`);
try {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  created = true;
  const setup = await admin.connect();
  try {
    await setup.query(`SET search_path TO "${schema}", public`);
    const migrations = await readdir(
      new URL('../prisma/migrations/', import.meta.url),
      { withFileTypes: true },
    );
    for (const directory of migrations
      .filter((entry) => entry.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const sql = await readFile(
        new URL(
          `../prisma/migrations/${directory.name}/migration.sql`,
          import.meta.url,
        ),
        'utf8',
      );
      // btree_gist already exists from the applied development migrations.
      const enumAdditions = /ALTER TYPE "[^"]+" ADD VALUE '[^']+';/g;
      for (const statement of sql.match(enumAdditions) ?? [])
        await setup.query(statement);
      await setup.query(
        sql
          .replace(enumAdditions, '')
          .replace(/CREATE EXTENSION IF NOT EXISTS btree_gist;/g, ''),
      );
    }
    // Ensure synthetic foreign keys never reference real development rows.
    const outside = await setup.query(
      `SELECT count(*)::int AS count FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace JOIN pg_class r ON r.oid=c.confrelid JOIN pg_namespace rn ON rn.oid=r.relnamespace WHERE n.nspname=$1 AND c.contype='f' AND rn.nspname<>$1`,
      [schema],
    );
    assert.equal(outside.rows[0].count, 0);
  } finally {
    setup.release();
  }
  db = new PrismaClient({
    adapter: new PrismaNeon(
      {
        connectionString: process.env.DIRECT_URL,
        options: `-c search_path=${schema},public`,
        max: 8,
      },
      { schema },
    ),
  });
  const rawSchema = await db.$queryRawUnsafe(
    'SELECT current_schema()::text AS schema',
  );
  assert.equal(
    rawSchema[0].schema,
    schema,
    'Raw service SQL must use synthetic schema',
  );
  const audit = new AuditService(db),
    settings = new SettingsService(db, audit);
  const rentals = new EquipmentRentalsService(db, audit, settings);
  const operations = new EquipmentRentalOperationsService(
    db,
    audit,
    settings,
    rentals,
  );
  await db.resortSetting.findUniqueOrThrow({ where: { id: 1 } });
  const role = await db.role.create({
    data: { key: 'VERIFY', name: 'Verification' },
  });
  const user = await db.user.create({
    data: {
      email: 'verify@example.invalid',
      passwordHash: 'not-a-login-hash',
      firstName: 'Test',
      lastName: 'Staff',
      roleId: role.id,
    },
  });
  const actor = { sub: user.id };
  const pkg = await db.package.create({
    data: {
      name: 'Verification',
      slug: 'verification',
      type: 'DAY_TOUR',
      pricingMode: 'FIXED',
      basePrice: '100.00',
    },
  });
  const guest = await db.guestProfile.create({
    data: {
      firstName: 'Synthetic',
      lastName: 'Guest',
      email: 'guest@example.invalid',
      phone: '0000000000',
    },
  });
  async function stay() {
    return db.reservation.create({
      data: {
        bookingReference: 'VERIFY-' + randomUUID().slice(0, 16),
        guestProfileId: guest.id,
        packageId: pkg.id,
        packageName: pkg.name,
        packageType: 'DAY_TOUR',
        pricingMode: 'FIXED',
        startDate: new RealDate(`${day}T00:00:00Z`),
        endDate: new RealDate(
          new RealDate(`${day}T00:00:00Z`).getTime() + 86400000,
        ),
        guestCount: 1,
        contactFirstName: 'Synthetic',
        contactLastName: 'Guest',
        contactEmail: 'guest@example.invalid',
        contactPhone: '0000000000',
        packageSubtotal: '100.00',
        entranceSubtotal: '0.00',
        totalAmount: '100.00',
        depositPercentage: 100,
        requiredDepositAmount: '100.00',
        checkInTime: '08:00',
        checkOutTime: '17:00',
        status: 'CHECKED_IN',
        createdAt: new RealDate(fixed.getTime() - 60000),
        checkedInAt: fixed,
        checkedInByUserId: user.id,
      },
    });
  }
  const category = await db.equipmentCategory.create({
    data: { name: 'Verification', isActive: true },
  });
  async function equipment(trackingMode) {
    const type = await db.equipmentType.create({
      data: {
        categoryId: category.id,
        name: 'Verify-' + randomUUID(),
        trackingMode,
        isRentable: true,
        rentalPrice: '50.00',
        pricingMode: 'PER_INTERVAL',
        rentalIntervalMinutes: 3,
        status: 'ACTIVE',
        ...(trackingMode === 'QUANTITY'
          ? { totalQuantity: 1, unavailableQuantity: 0 }
          : {}),
      },
    });
    if (trackingMode === 'INDIVIDUAL')
      await db.equipmentAsset.create({
        data: { equipmentTypeId: type.id, code: 'VERIFY-' + randomUUID() },
      });
    return type;
  }
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixed.getTime()]));
    }
    static now() {
      return fixed.getTime();
    }
  };
  const input = (
    reservationId,
    equipmentTypeId,
    idempotencyKey = randomUUID(),
  ) =>
    IssueEquipmentRentalDto.schema.parse({
      reservationId,
      equipmentTypeId,
      quantity: 1,
      blocks: 1,
      expectedRate: {
        price: '50.00',
        pricingMode: 'PER_INTERVAL',
        intervalMinutes: 3,
      },
      payment: { amount: '50.00', method: 'CASH' },
      idempotencyKey,
    });
  for (const tracking of ['QUANTITY', 'INDIVIDUAL']) {
    const type = await equipment(tracking),
      first = await stay(),
      second = await stay();
    const attempts = await Promise.allSettled([
      rentals.issue(actor, input(first.id, type.id), {}),
      rentals.issue(actor, input(second.id, type.id), {}),
    ]);
    if (!attempts.some((r) => r.status === 'fulfilled'))
      throw new Error(attempts.map((r) => r.reason?.message).join(' | '));
    assert.equal(attempts.filter((r) => r.status === 'fulfilled').length, 1);
    const failure = attempts.find((r) => r.status === 'rejected');
    assert.equal(failure.reason.getStatus(), 409);
    assert.equal(
      await db.equipmentRental.count({ where: { equipmentTypeId: type.id } }),
      1,
    );
    assert.equal(
      await db.equipmentRentalCharge.count({
        where: { rental: { equipmentTypeId: type.id } },
      }),
      1,
    );
    assert.equal(
      await db.equipmentRentalPayment.count({
        where: { rental: { equipmentTypeId: type.id } },
      }),
      1,
    );
    if (tracking === 'INDIVIDUAL')
      assert.equal(
        await db.equipmentRentalAssetOccupancy.count({
          where: { assignment: { rental: { equipmentTypeId: type.id } } },
        }),
        1,
      );
    results.push(
      `${tracking}: competing stays produce one paid rental and one capacity conflict`,
    );
  }
  const retryType = await equipment('QUANTITY'),
    retryStay = await stay(),
    request = input(retryStay.id, retryType.id);
  const retries = await Promise.all([
    rentals.issue(actor, request, {}),
    rentals.issue(actor, request, {}),
  ]);
  assert.equal(retries[0].id, retries[1].id);
  assert.equal(
    await db.equipmentRental.count({
      where: { equipmentTypeId: retryType.id },
    }),
    1,
  );
  assert.equal(
    await db.auditLog.count({
      where: { targetId: retries[0].id, action: 'equipment_rental.issued' },
    }),
    1,
  );
  results.push(
    'Concurrent identical issuance retries preserve one rental and one audit',
  );
  const issued = retries[0];
  const returning = ReturnEquipmentRentalDto.schema.parse({
    idempotencyKey: randomUUID(),
  });
  const extending = ExtendEquipmentRentalDto.schema.parse({
    blocks: 1,
    expectedDueAt: issued.dueAt,
    expectedRate: request.expectedRate,
    payment: request.payment,
    idempotencyKey: randomUUID(),
  });
  const race = await Promise.allSettled([
    operations.returnRental(actor, issued.id, returning, {}),
    operations.extend(actor, issued.id, extending, {}),
  ]);
  assert.equal(race[0].status, 'fulfilled');
  if (race[1].status === 'rejected')
    assert.equal(race[1].reason.getStatus(), 409);
  const final = await rentals.findOne(issued.id);
  assert.equal(final.status, 'RETURNED');
  assert.equal(final.returnedQuantity, 1);
  assert.equal(final.paymentSummary.balanceDue, '0.00');
  assert.equal(final.charges.length, race[1].status === 'fulfilled' ? 2 : 1);
  assert.equal(final.payments.length, final.charges.length);
  results.push(
    'Return versus extension serializes to a complete return with no unpaid or orphan extension',
  );
  const duplicateReturn = await Promise.all([
    operations.returnRental(actor, issued.id, returning, {}),
    operations.returnRental(actor, issued.id, returning, {}),
  ]);
  assert.equal(duplicateReturn[0].returnedAt, duplicateReturn[1].returnedAt);
  assert.equal(
    await db.auditLog.count({
      where: { targetId: issued.id, action: 'equipment_rental.returned' },
    }),
    1,
  );
  results.push(
    'Concurrent recorded return retries preserve attendance and one audit',
  );
  console.log(JSON.stringify({ passed: results }, null, 2));
} catch (error) {
  console.error(
    'Rental concurrency verification failed:',
    String(error.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[redacted]'),
  );
  process.exitCode = 1;
} finally {
  globalThis.Date = RealDate;
  await db?.$disconnect().catch(() => {});
  if (created) {
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    console.log('Synthetic verification schema removed.');
  }
  await admin.end();
}
