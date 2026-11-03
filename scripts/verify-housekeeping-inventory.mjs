import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readdir, readFile } from 'node:fs/promises';
import { Pool as NeonPool, neonConfig } from '@neondatabase/serverless';
import { Pool as PostgresPool } from 'pg';
import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaPg } from '@prisma/adapter-pg';

assert(
  process.argv.includes('--development'),
  'Requires --development and a development DIRECT_URL',
);
assert(process.env.DIRECT_URL, 'DIRECT_URL is required');
const databaseProvider = process.env.DATABASE_PROVIDER ?? 'neon';
assert(
  databaseProvider === 'neon' || databaseProvider === 'postgres',
  'DATABASE_PROVIDER must be neon or postgres',
);
const require = createRequire(import.meta.url);
const { PrismaClient } = require('../dist/generated/prisma/client.js');
const { AuditService } = require('../dist/audit/audit.service.js');
const {
  HousekeepingInventoryService,
} = require('../dist/housekeeping-inventory/housekeeping-inventory.service.js');
const {
  HousekeepingService,
} = require('../dist/housekeeping/housekeeping.service.js');
const {
  CreateHousekeepingMaterialMovementDto,
} = require('../dist/housekeeping-inventory/dto/housekeeping-inventory.dto.js');
if (databaseProvider === 'neon') neonConfig.webSocketConstructor = WebSocket;
const schema = `housekeeping_verify_${randomUUID().replaceAll('-', '')}`;
assert(/^housekeeping_verify_[a-f0-9]{32}$/.test(schema));
const admin = new (databaseProvider === 'postgres' ? PostgresPool : NeonPool)({
  connectionString: process.env.DIRECT_URL,
});
let db,
  created = false;
const results = [];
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
      const enumAdditions = /ALTER TYPE "[^"]+" ADD VALUE '[^']+';/g;
      for (const statement of sql.match(enumAdditions) ?? [])
        await setup.query(statement);
      await setup.query(
        sql
          .replace(enumAdditions, '')
          .replace(/CREATE EXTENSION IF NOT EXISTS btree_gist;/g, ''),
      );
    }
    const outside = await setup.query(
      `SELECT count(*)::int AS count FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace JOIN pg_class r ON r.oid=c.confrelid JOIN pg_namespace rn ON rn.oid=r.relnamespace WHERE n.nspname=$1 AND c.contype='f' AND rn.nspname<>$1`,
      [schema],
    );
    assert.equal(
      outside.rows[0].count,
      0,
      'Synthetic rows must not reference development data',
    );
  } finally {
    setup.release();
  }
  const adapter =
    databaseProvider === 'postgres'
      ? new PrismaPg(
          {
            connectionString: process.env.DIRECT_URL,
            max: 8,
            options: `-c search_path=${schema},public`,
          },
          { schema },
        )
      : new PrismaNeon(
          {
            connectionString: process.env.DIRECT_URL,
            options: `-c search_path=${schema},public`,
            max: 8,
          },
          { schema },
        );
  db = new PrismaClient({ adapter });
  assert.equal(
    (await db.$queryRawUnsafe('SELECT current_schema()::text AS schema'))[0]
      .schema,
    schema,
  );
  const audit = new AuditService(db);
  const inventory = new HousekeepingInventoryService(db, audit);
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
  const actor = { sub: user.id, role: 'SUPERADMIN' };
  const accommodation = await db.accommodationType.create({
    data: { name: 'Verification room', maxGuests: 2 },
  });
  const room = await db.accommodationUnit.create({
    data: {
      code: 'VERIFY-1',
      name: 'Verification 1',
      accommodationTypeId: accommodation.id,
    },
  });
  const department = await db.staffDepartment.create({
    data: { name: 'Verification housekeeping', housekeepingEnabled: true },
  });
  const job = await db.staffJobTitle.create({
    data: { name: 'Verification attendant' },
  });
  const employee = await db.staffProfile.create({
    data: {
      employeeNumber: 'VERIFY-1',
      firstName: 'Test',
      lastName: 'Staff',
      departmentId: department.id,
      jobTitleId: job.id,
      employmentType: 'REGULAR',
      startDate: new Date('2020-01-01'),
      userId: user.id,
    },
  });
  const task = await db.housekeepingTask.create({
    data: {
      accommodationUnitId: room.id,
      createdByUserId: user.id,
      status: 'IN_PROGRESS',
      assignedToStaffId: employee.id,
    },
  });
  const post = (dto) =>
    inventory.createMovement(
      actor,
      CreateHousekeepingMaterialMovementDto.schema.parse({
        idempotencyKey: randomUUID(),
        ...dto,
      }),
      {},
    );
  const line = (materialId, quantity, sourceHoldingId) => ({
    materialId,
    quantity,
    ...(sourceHoldingId ? { sourceHoldingId } : {}),
  });
  async function material(kind) {
    const unit = await db.housekeepingMaterialUnit.upsert({
      where: { code: 'PIECE' },
      update: {},
      create: { code: 'PIECE', symbol: 'pc' },
    });
    return inventory.createMaterial(
      actor,
      {
        sku: randomUUID(),
        name: 'Synthetic material',
        kind,
        unitId: unit.id,
        lowStockThreshold: '0',
      },
      {},
    );
  }
  const issue = (id, quantity, extra = {}) =>
    post({
      type: 'ISSUE',
      destination: { location: 'GENERAL_USE' },
      lines: [line(id, quantity)],
      ...extra,
    });
  const reconcile = async () => {
    const mismatch = await db.$queryRawUnsafe(
      'SELECT m.id FROM housekeeping_materials m LEFT JOIN housekeeping_material_holdings h ON h.material_id=m.id GROUP BY m.id HAVING m.in_use_quantity <> COALESCE(SUM(h.quantity),0) OR m.in_use_quantity < 0 OR m.on_hand_quantity < 0',
    );
    assert.equal(
      mismatch.length,
      0,
      'Material aggregate must match current holdings',
    );
  };
  function singleWinner(race) {
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
    const isConflict = (error) =>
      error?.getStatus?.() === 409 || error?.code === 'P2034';
    assert.equal(
      race.filter((r) => r.status === 'rejected' && isConflict(r.reason))
        .length,
      1,
    );
    return race.find((r) => r.status === 'fulfilled').value;
  }
  const supply = await material('CONSUMABLE');
  await post({ type: 'STOCK_IN', lines: [line(supply.id, '10')] });
  const winner = singleWinner(
    await Promise.allSettled([issue(supply.id, '7'), issue(supply.id, '7')]),
  );
  await reconcile();
  assert.equal((await inventory.getMaterial(supply.id)).onHandQuantity, '3');
  results.push('Concurrent issues cannot overspend available stock');
  const retryDto = {
    type: 'ISSUE',
    idempotencyKey: randomUUID(),
    destination: { location: 'GENERAL_USE' },
    lines: [line(supply.id, '3')],
  };
  const retries = await Promise.all([post(retryDto), post(retryDto)]);
  assert.equal(retries[0].id, retries[1].id);
  assert.equal(
    await db.housekeepingMaterialMovement.count({
      where: { idempotencyKey: retryDto.idempotencyKey },
    }),
    1,
  );
  await assert.rejects(
    post({ ...retryDto, lines: [line(supply.id, '2')] }),
    (error) => error.getStatus() === 409,
  );
  await reconcile();
  results.push(
    'Concurrent identical retries create one movement and changed intent conflicts',
  );
  const source = winner.lines[0].destinationHolding.id;
  singleWinner(
    await Promise.allSettled([
      post({ type: 'CONSUME', lines: [line(supply.id, '5', source)] }),
      post({ type: 'RETURN_TO_STOCK', lines: [line(supply.id, '5', source)] }),
    ]),
  );
  assert.equal(
    (
      await db.housekeepingMaterialHolding.findUniqueOrThrow({
        where: { id: source },
      })
    ).quantity.toString(),
    '2',
  );
  await reconcile();
  results.push(
    'Concurrent consume and return cannot close the same quantity twice',
  );
  const towel = await material('REUSABLE');
  await post({ type: 'STOCK_IN', lines: [line(towel.id, '10')] });
  const roomIssue = await issue(towel.id, '7', {
    destination: { location: 'ROOM' },
    housekeepingTaskId: task.id,
  });
  const roomSource = roomIssue.lines[0].destinationHolding.id;
  singleWinner(
    await Promise.allSettled([
      post({
        type: 'TRANSFER',
        destination: { location: 'LAUNDRY' },
        lines: [line(towel.id, '5', roomSource)],
      }),
      post({
        type: 'TRANSFER',
        destination: { location: 'MAINTENANCE' },
        lines: [line(towel.id, '5', roomSource)],
      }),
    ]),
  );
  await reconcile();
  await new HousekeepingService(db, audit).complete(actor, task.id, {
    dispositions: [
      {
        sourceHoldingId: roomSource,
        type: 'KEEP_IN_ROOM',
        quantity: '2',
      },
    ],
  });
  assert.equal((await inventory.getMaterial(towel.id)).inUseQuantity, '7');
  await issue(towel.id, '3', {
    destination: { location: 'ROOM', accommodationUnitId: room.id },
  });
  await reconcile();
  results.push(
    'Concurrent transfers preserve room/process holdings and task completion leaves inventory open',
  );
  const consumable = await material('CONSUMABLE');
  await post({ type: 'STOCK_IN', lines: [line(consumable.id, '10')] });
  const issued = await issue(consumable.id, '10');
  const holdingId = issued.lines[0].destinationHolding.id;
  await post({ type: 'CONSUME', lines: [line(consumable.id, '6', holdingId)] });
  await post({
    type: 'RETURN_TO_STOCK',
    lines: [line(consumable.id, '4', holdingId)],
  });
  assert.equal(
    (await inventory.getMaterial(consumable.id)).onHandQuantity,
    '4',
  );
  assert.equal((await inventory.getMaterial(consumable.id)).inUseQuantity, '0');
  await assert.rejects(
    post({ type: 'CONSUME', lines: [line(consumable.id, '1', holdingId)] }),
    (error) => error.getStatus() === 409,
  );
  await reconcile();
  results.push(
    'Partial consumption and unused returns close a consumable holding exactly',
  );
  const failedKey = randomUUID();
  const rollbackInventory = new HousekeepingInventoryService(db, {
    record: async () => {
      throw new Error('Synthetic audit failure');
    },
  });
  const beforeRollback = await inventory.getMaterial(consumable.id);
  await assert.rejects(
    rollbackInventory.createMovement(
      actor,
      CreateHousekeepingMaterialMovementDto.schema.parse({
        type: 'ISSUE',
        idempotencyKey: failedKey,
        destination: { location: 'GENERAL_USE' },
        lines: [line(consumable.id, '1')],
      }),
      {},
    ),
    /Synthetic audit failure/,
  );
  assert.deepEqual(await inventory.getMaterial(consumable.id), beforeRollback);
  assert.equal(
    await db.housekeepingMaterialMovement.count({
      where: { idempotencyKey: failedKey },
    }),
    0,
  );
  await reconcile();
  results.push(
    'Audit failure rolls back balances, holdings, movement header, and lines',
  );
  process.stdout.write(JSON.stringify({ passed: results }, null, 2) + '\n');
} catch (error) {
  process.stderr.write(
    'Housekeeping verification failed: ' +
      String(error.stack ?? error.message).replace(
        /postgres(?:ql)?:\/\/\S+/g,
        '[redacted]',
      ) +
      '\n',
  );
  process.exitCode = 1;
} finally {
  await db?.$disconnect().catch(() => {});
  if (created) {
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    process.stdout.write('Synthetic verification schema removed.\n');
  }
  await admin.end();
}
