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
  const locations = await inventory.listLocations({ page: 1, limit: 100 });
  const loc = (type) =>
    locations.data.find(
      (entry) =>
        entry.type === type &&
        (type !== 'ROOM' || entry.accommodationUnitId === room.id),
    ).id;
  const line = (materialId, quantity) => ({ materialId, quantity });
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
      destinationLocationId: loc('GENERAL_USE'),
      lines: [line(id, quantity)],
      ...extra,
    });
  const balance = async (materialId, locationId) =>
    (
      await db.housekeepingMaterialBalance.findUnique({
        where: { materialId_locationId: { materialId, locationId } },
      })
    )?.quantity.toString() ?? '0';
  const reconcile = async () => {
    const invalid = await db.$queryRawUnsafe(
      'SELECT b.id FROM housekeeping_material_balances b WHERE b.quantity < 0 OR b.quantity < (SELECT COALESCE(SUM(a.quantity),0) FROM housekeeping_task_material_allocations a WHERE a.material_id=b.material_id AND a.location_id=b.location_id)',
    );
    assert.equal(
      invalid.length,
      0,
      'Allocations cannot exceed physical balances',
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
  singleWinner(
    await Promise.allSettled([issue(supply.id, '7'), issue(supply.id, '7')]),
  );
  await reconcile();
  assert.equal(await balance(supply.id, loc('STOCKROOM')), '3');
  results.push('Concurrent issues cannot overspend available stock');
  const retryDto = {
    type: 'ISSUE',
    idempotencyKey: randomUUID(),
    destinationLocationId: loc('GENERAL_USE'),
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
  assert.equal(
    await db.housekeepingMaterialBalance.count({
      where: { materialId: supply.id, locationId: loc('GENERAL_USE') },
    }),
    1,
  );
  assert.equal(await balance(supply.id, loc('GENERAL_USE')), '10');
  results.push(
    'Repeated issues merge into one balance; identical retries create one immutable history record',
  );
  singleWinner(
    await Promise.allSettled([
      post({
        type: 'CONSUME',
        sourceLocationId: loc('GENERAL_USE'),
        lines: [line(supply.id, '6')],
      }),
      post({
        type: 'RETURN_TO_STOCK',
        sourceLocationId: loc('GENERAL_USE'),
        lines: [line(supply.id, '6')],
      }),
    ]),
  );
  assert.equal(await balance(supply.id, loc('GENERAL_USE')), '4');
  await reconcile();
  results.push(
    'Concurrent consumption and return cannot spend the same quantity twice',
  );
  const towel = await material('REUSABLE');
  await post({ type: 'STOCK_IN', lines: [line(towel.id, '10')] });
  await issue(towel.id, '5', {
    destinationLocationId: loc('ROOM'),
    housekeepingTaskId: task.id,
  });
  await issue(towel.id, '2', {
    destinationLocationId: loc('ROOM'),
    housekeepingTaskId: task.id,
  });
  assert.equal(
    await db.housekeepingTaskMaterialAllocation.count({
      where: { housekeepingTaskId: task.id },
    }),
    1,
  );
  await assert.rejects(
    post({
      type: 'RETURN_TO_STOCK',
      sourceLocationId: loc('ROOM'),
      lines: [line(towel.id, '1')],
    }),
    (error) => error.getStatus() === 409,
  );
  const allocation =
    await db.housekeepingTaskMaterialAllocation.findFirstOrThrow({
      where: { housekeepingTaskId: task.id },
    });
  const housekeeping = new HousekeepingService(db, audit, undefined, inventory);
  const dto = {
    operationKey: randomUUID(),
    dispositions: [
      {
        sourceAllocationId: allocation.id,
        type: 'KEEP_IN_ROOM',
        quantity: '2',
      },
      {
        sourceAllocationId: allocation.id,
        type: 'TRANSFER',
        quantity: '3',
        destinationLocation: 'LAUNDRY',
      },
      {
        sourceAllocationId: allocation.id,
        type: 'DISPOSE',
        quantity: '2',
        reason: 'Synthetic damage',
      },
    ],
  };
  await assert.rejects(
    housekeeping.complete(actor, task.id, {
      ...dto,
      dispositions: dto.dispositions.slice(0, 2),
    }),
    (error) => error.getStatus() === 409,
  );
  assert.equal(await balance(towel.id, loc('ROOM')), '7');
  await housekeeping.complete(actor, task.id, dto);
  await housekeeping.complete(actor, task.id, dto);
  assert.equal(await balance(towel.id, loc('ROOM')), '2');
  assert.equal(await balance(towel.id, loc('LAUNDRY')), '3');
  assert.equal(
    (
      await db.housekeepingTaskMaterialAllocation.findUniqueOrThrow({
        where: { id: allocation.id },
      })
    ).quantity.toString(),
    '0',
  );
  assert.equal(
    await db.housekeepingTaskDisposition.count({
      where: { housekeepingTaskId: task.id },
    }),
    3,
  );
  await issue(towel.id, '1', { destinationLocationId: loc('ROOM') });
  assert.equal(await balance(towel.id, loc('ROOM')), '3');
  await reconcile();
  results.push(
    'Task allocations protect shared stock; split completion preserves room stock and replays exactly once',
  );
  const failedKey = randomUUID();
  const rollbackInventory = new HousekeepingInventoryService(db, {
    record: async () => {
      throw new Error('Synthetic audit failure');
    },
  });
  const beforeRollback = await inventory.getMaterial(towel.id);
  await assert.rejects(
    rollbackInventory.createMovement(
      actor,
      CreateHousekeepingMaterialMovementDto.schema.parse({
        type: 'ISSUE',
        idempotencyKey: failedKey,
        destinationLocationId: loc('GENERAL_USE'),
        lines: [line(towel.id, '1')],
      }),
      {},
    ),
    /Synthetic audit failure/,
  );
  assert.deepEqual(await inventory.getMaterial(towel.id), beforeRollback);
  assert.equal(
    await db.housekeepingMaterialMovement.count({
      where: { idempotencyKey: failedKey },
    }),
    0,
  );
  await reconcile();
  results.push(
    'Audit failure rolls back balances, allocations, movement header and lines',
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
