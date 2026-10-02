import 'dotenv/config';
import { PrismaNeon } from '@prisma/adapter-neon';
import { createHash } from 'node:crypto';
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
import { PrismaClient } from '../src/generated/prisma/client';
import { permissions, roles } from './identity-definitions';
import { seedDemoData } from './demo-fixtures';
import { seedTestingFixtures } from './testing-fixtures';

function quote(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

async function main() {
  if (process.argv.includes('--preview')) {
    if (!process.env.DIRECT_URL) throw new Error('DIRECT_URL is required.');
    const target = new URL(process.env.DIRECT_URL);
    process.stdout.write(
      `Reset target: ${target.hostname}${target.pathname}\nNo database connection or changes made.\n`,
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
  const db = new PrismaClient({
    adapter: new PrismaNeon({ connectionString: connection }),
  });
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
        for (const permission of permissions)
          await tx.permission.create({ data: permission });
        for (const role of roles) {
          await tx.role.create({
            data: {
              key: role.key,
              name: role.name,
              description: role.description,
              isSystem: true,
              rolePermissions: {
                create: role.permissions.map((key) => ({
                  permission: { connect: { key } },
                })),
              },
            },
          });
        }
        await tx.resortSetting.create({ data: { id: 1 } });
        process.stdout.write('Seeding catalog and booking scenarios.\n');
        await seedDemoData(tx);
        process.stdout.write('Seeding HRIS and housekeeping scenarios.\n');
        await seedTestingFixtures(tx);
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
            const key = createHash('sha256')
              .update(String(row.id))
              .digest('hex');
            row.provider_asset_id = `test-reused-${key}`;
            row.public_id = `munimuni/test-reused/${key}`;
            delete row.parent_name;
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
            (item) => enums.has(item.type) && !item.isList,
          )) {
            const values = enums.get(field.type)!;
            if (!/Status$|Conflict$|Condition$/.test(field.type)) continue;
            const found = await tx.$queryRawUnsafe<{ value: string }[]>(
              `SELECT DISTINCT ${quote(field.dbName ?? field.name)}::text AS value FROM ${quote(table)}`,
            );
            const missing = values.filter(
              (value) => !found.some((item) => item.value === value),
            );
            if (missing.length)
              throw new Error(
                `Seed coverage missing ${model.name}.${field.name}: ${missing.join(', ')}`,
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
        for (const [table, column, values] of [
          ['staff_profiles', 'status', ['ACTIVE', 'ENDED']],
          ['staff_attendance', 'outcome', ['PRESENT', 'ABSENT', 'EXCUSED']],
          [
            'staff_leaves',
            'status',
            ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'WITHDRAWN'],
          ],
          [
            'attendance_corrections',
            'status',
            ['PENDING', 'APPROVED', 'REJECTED'],
          ],
        ] as const) {
          const rows = await tx.$queryRawUnsafe<{ value: string }[]>(
            `SELECT DISTINCT ${quote(column)} AS value FROM ${quote(table)}`,
          );
          const missing = values.filter(
            (value) => !rows.some((row) => row.value === value),
          );
          if (missing.length)
            throw new Error(
              `Seed coverage missing ${table}.${column}: ${missing.join(', ')}`,
            );
        }
        return { preservedPhotos, counts };
      },
      { timeout: 300000, maxWait: 10000 },
    );
    process.stdout.write(
      `${JSON.stringify(report, null, 2)}\nTesting reset completed.\n`,
    );
  } finally {
    await db.$disconnect();
  }
}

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
