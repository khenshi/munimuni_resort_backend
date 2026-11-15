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
  PaymentAccountsService,
} = require('../dist/settings/payment-accounts.service.js');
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
const { EquipmentService } = require('../dist/equipment/equipment.service.js');
const {
  HousekeepingService,
} = require('../dist/housekeeping/housekeeping.service.js');
const {
  ReservationStaysService,
} = require('../dist/reservations/reservation-stays.service.js');
const {
  ReservationManagementService,
} = require('../dist/reservations/reservation-management.service.js');
const {
  ReservationConfirmationService,
} = require('../dist/reservations/reservation-confirmation.service.js');
const {
  UpdateEquipmentStockDto,
  UpdateEquipmentAssetDto,
} = require('../dist/equipment/dto/equipment.dto.js');
const {
  AddEquipmentRentalChargeDto,
  RecordEquipmentRentalPaymentDto,
  VoidEquipmentRentalPaymentDto,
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
    settings = new SettingsService(db, audit),
    accounts = new PaymentAccountsService(db, undefined, audit, undefined);
  const rentals = new EquipmentRentalsService(db, audit, settings, accounts);
  const operations = new EquipmentRentalOperationsService(
    db,
    audit,
    settings,
    rentals,
    accounts,
  );
  const inventory = new EquipmentService(db, audit);
  const management = new ReservationManagementService(
    db,
    audit,
    new ReservationConfirmationService(audit),
  );
  const stays = new ReservationStaysService(
    db,
    audit,
    management,
    new HousekeepingService(db, audit),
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
  async function equipment(trackingMode) {
    const type = await db.equipmentType.create({
      data: {
        name: 'Verify-' + randomUUID(),
        trackingMode,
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
  const constrainedType = await equipment('QUANTITY');
  for (const assignment of [
    'rental_price = NULL',
    'pricing_mode = NULL',
    'rental_price = 0',
    'rental_price = -1',
    'rental_interval_minutes = NULL',
    'rental_interval_minutes = 0',
    'rental_interval_minutes = 1441',
    "pricing_mode = 'PER_USE', rental_interval_minutes = 3",
  ]) {
    await assert.rejects(
      admin.query(
        `UPDATE "${schema}".equipment_types SET ${assignment} WHERE id = $1::uuid`,
        [constrainedType.id],
      ),
      (error) => ['23502', '23514'].includes(error.code),
    );
  }
  results.push(
    'Database rejects missing/nonpositive rental rates and invalid intervals',
  );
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
    if (typeof failure.reason.getStatus !== 'function') throw failure.reason;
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
      await db.payment.count({
        where: {
          purpose: 'EQUIPMENT_RENTAL',
          equipmentRental: { equipmentTypeId: type.id },
        },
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
  function oneWinner(attempts) {
    assert.equal(attempts.filter((r) => r.status === 'fulfilled').length, 1);
    const failure = attempts.find((r) => r.status === 'rejected');
    if (typeof failure.reason.getStatus !== 'function') throw failure.reason;
    assert.equal(failure.reason.getStatus(), 409);
  }
  async function checkoutReady() {
    const row = await stay();
    await db.reservationOccupant.create({
      data: {
        reservationId: row.id,
        firstName: 'Synthetic',
        lastName: 'Guest',
        category: 'ADULT',
        position: 1,
      },
    });
    await db.payment.create({
      data: {
        reservationId: row.id,
        reference: 'VERIFY-' + randomUUID().slice(0, 20),
        amount: '100.00',
        method: 'CASH',
        receivedAt: fixed,
        recordedByUserId: actor.sub,
      },
    });
    assert.equal((await stays.readiness(row.id)).checkOut.blockers.length, 0);
    return row;
  }
  const stockType = await equipment('QUANTITY'),
    stockStay = await stay();
  await db.equipmentType.update({
    where: { id: stockType.id },
    data: { totalQuantity: 2 },
  });
  const stockRequest = IssueEquipmentRentalDto.schema.parse({
    ...input(stockStay.id, stockType.id),
    quantity: 2,
    payment: { amount: '100.00', method: 'CASH' },
  });
  oneWinner(
    await Promise.allSettled([
      rentals.issue(actor, stockRequest, {}),
      inventory.updateStock(
        actor,
        stockType.id,
        UpdateEquipmentStockDto.schema.parse({
          totalQuantity: 2,
          unavailableQuantity: 1,
        }),
        {},
      ),
    ]),
  );
  const stock = await db.equipmentType.findUniqueOrThrow({
    where: { id: stockType.id },
  });
  const owned = await db.equipmentRental.findMany({
    where: { equipmentTypeId: stockType.id, status: 'ISSUED' },
  });
  assert(
    stock.totalQuantity - stock.unavailableQuantity >=
      owned.reduce((sum, r) => sum + r.quantity - r.returnedQuantity, 0),
  );
  results.push(
    'Quantity stock edit versus issuance preserves enough usable stock for every issued item',
  );

  const assetType = await equipment('INDIVIDUAL'),
    assetStay = await stay();
  await db.equipmentAsset.create({
    data: { equipmentTypeId: assetType.id, code: 'VERIFY-' + randomUUID() },
  });
  const asset = await db.equipmentAsset.findFirstOrThrow({
    where: { equipmentTypeId: assetType.id },
  });
  oneWinner(
    await Promise.allSettled([
      rentals.issue(
        actor,
        IssueEquipmentRentalDto.schema.parse({
          ...input(assetStay.id, assetType.id),
          equipmentAssetIds: [asset.id],
        }),
        {},
      ),
      inventory.updateAsset(
        actor,
        asset.id,
        UpdateEquipmentAssetDto.schema.parse({ status: 'MAINTENANCE' }),
        {},
      ),
    ]),
  );
  const assetAfter = await db.equipmentAsset.findUniqueOrThrow({
    where: { id: asset.id },
  });
  const occupancy = await db.equipmentRentalAssetOccupancy.findUnique({
    where: { equipmentAssetId: asset.id },
  });
  assert.equal(assetAfter.status, occupancy ? 'AVAILABLE' : 'MAINTENANCE');
  results.push(
    'Individual asset edit versus issuance cannot put rented equipment into maintenance',
  );

  const departing = await checkoutReady(),
    departingType = await equipment('QUANTITY');
  oneWinner(
    await Promise.allSettled([
      rentals.issue(actor, input(departing.id, departingType.id), {}),
      stays.checkOut(actor, departing.id, {}),
    ]),
  );
  const departingAfter = await db.reservation.findUniqueOrThrow({
    where: { id: departing.id },
  });
  const departingRentals = await db.equipmentRental.count({
    where: { reservationId: departing.id, status: 'ISSUED' },
  });
  assert.equal(
    departingAfter.status,
    departingRentals ? 'CHECKED_IN' : 'CHECKED_OUT',
  );
  results.push(
    'New paid rental versus checkout cannot leave equipment owned by a checked-out stay',
  );

  const collecting = await checkoutReady(),
    collectingType = await equipment('QUANTITY');
  const collectingRental = await rentals.issue(
    actor,
    input(collecting.id, collectingType.id),
    {},
  );
  assert(
    (await stays.readiness(collecting.id)).checkOut.blockers.includes(
      'RENTAL_ITEMS_OUTSTANDING',
    ),
  );
  const collected = await Promise.allSettled([
    operations.returnRental(
      actor,
      collectingRental.id,
      ReturnEquipmentRentalDto.schema.parse({ idempotencyKey: randomUUID() }),
      {},
    ),
    stays.checkOut(actor, collecting.id, {}),
  ]);
  assert.equal(collected[0].status, 'fulfilled');
  if (collected[1].status === 'rejected')
    assert.equal(collected[1].reason.getStatus(), 409);
  assert.equal((await rentals.findOne(collectingRental.id)).status, 'RETURNED');
  await stays.checkOut(actor, collecting.id, {});
  assert.equal(
    (await db.reservation.findUniqueOrThrow({ where: { id: collecting.id } }))
      .status,
    'CHECKED_OUT',
  );
  assert.equal(
    await db.auditLog.count({
      where: { targetId: collecting.id, action: 'reservation.checked_out' },
    }),
    1,
  );
  results.push(
    'Full return versus checkout clears ownership before departure and preserves one checkout audit',
  );

  const charging = await checkoutReady(),
    chargingType = await equipment('QUANTITY');
  const chargingRental = await rentals.issue(
    actor,
    input(charging.id, chargingType.id),
    {},
  );
  await operations.returnRental(
    actor,
    chargingRental.id,
    ReturnEquipmentRentalDto.schema.parse({ idempotencyKey: randomUUID() }),
    {},
  );
  const assessed = await Promise.allSettled([
    operations.addCharge(
      actor,
      chargingRental.id,
      AddEquipmentRentalChargeDto.schema.parse({
        amount: '20.00',
        reason: 'Synthetic damage charge',
        idempotencyKey: randomUUID(),
      }),
      {},
    ),
    stays.checkOut(actor, charging.id, {}),
  ]);
  oneWinner(assessed);
  const chargingAfter = await db.reservation.findUniqueOrThrow({
    where: { id: charging.id },
  });
  const chargedAfter = await rentals.findOne(chargingRental.id);
  assert.equal(
    chargingAfter.status,
    chargedAfter.paymentSummary.balanceDue === '0.00'
      ? 'CHECKED_OUT'
      : 'CHECKED_IN',
  );
  results.push(
    'Extra charge versus checkout cannot create unpaid debt after departure',
  );

  const settling = await checkoutReady(),
    settlingType = await equipment('QUANTITY');
  const settlingRental = await rentals.issue(
    actor,
    input(settling.id, settlingType.id),
    {},
  );
  await operations.returnRental(
    actor,
    settlingRental.id,
    ReturnEquipmentRentalDto.schema.parse({ idempotencyKey: randomUUID() }),
    {},
  );
  await operations.addCharge(
    actor,
    settlingRental.id,
    AddEquipmentRentalChargeDto.schema.parse({
      amount: '20.00',
      reason: 'Synthetic charge',
      idempotencyKey: randomUUID(),
    }),
    {},
  );
  assert(
    (await stays.readiness(settling.id)).checkOut.blockers.includes(
      'RENTAL_PAYMENT_DUE',
    ),
  );
  const settled = await Promise.allSettled([
    operations.recordPayment(
      actor,
      settlingRental.id,
      RecordEquipmentRentalPaymentDto.schema.parse({
        amount: '20.00',
        method: 'CASH',
        idempotencyKey: randomUUID(),
      }),
      {},
    ),
    stays.checkOut(actor, settling.id, {}),
  ]);
  assert.equal(settled[0].status, 'fulfilled');
  if (settled[1].status === 'rejected')
    assert.equal(settled[1].reason.getStatus(), 409);
  assert.equal(
    (await rentals.findOne(settlingRental.id)).paymentSummary.balanceDue,
    '0.00',
  );
  await stays.checkOut(actor, settling.id, {});
  assert.equal(
    await db.payment.count({ where: { reservationId: settling.id } }),
    1,
    'Rental settlement must not add booking payments',
  );
  results.push(
    'Rental settlement versus checkout requires clearance first and does not alter booking payments',
  );

  const correcting = await checkoutReady(),
    correctingType = await equipment('QUANTITY');
  const correctingRental = await rentals.issue(
    actor,
    input(correcting.id, correctingType.id),
    {},
  );
  await operations.returnRental(
    actor,
    correctingRental.id,
    ReturnEquipmentRentalDto.schema.parse({ idempotencyKey: randomUUID() }),
    {},
  );
  // Database-generated payment createdAt uses the real clock; advance only this
  // isolated process so the test void timestamp respects that historical clock.
  fixed.setTime(Math.max(fixed.getTime(), new RealDate().getTime() + 1000));
  const corrections = await Promise.allSettled([
    operations.voidPayment(
      actor,
      correctingRental.id,
      correctingRental.payments[0].id,
      VoidEquipmentRentalPaymentDto.schema.parse({
        reason: 'Synthetic payment correction',
        idempotencyKey: randomUUID(),
      }),
      {},
    ),
    stays.checkOut(actor, correcting.id, {}),
  ]);
  assert.equal(corrections[0].status, 'fulfilled');
  if (corrections[1].status === 'rejected')
    assert.equal(corrections[1].reason.getStatus(), 409);
  const correctionAfter = await rentals.findOne(correctingRental.id);
  const correctionStay = await db.reservation.findUniqueOrThrow({
    where: { id: correcting.id },
  });
  assert.equal(correctionAfter.paymentSummary.balanceDue, '50.00');
  assert.equal(
    correctionStay.status,
    corrections[1].status === 'fulfilled' ? 'CHECKED_OUT' : 'CHECKED_IN',
  );
  results.push(
    'Payment correction versus checkout preserves debt and does not reopen a completed stay',
  );
  console.log(JSON.stringify({ passed: results }, null, 2));
} catch (error) {
  console.error(
    'Rental concurrency verification failed:',
    String(error.stack ?? error.message).replace(
      /postgres(?:ql)?:\/\/\S+/g,
      '[redacted]',
    ),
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
