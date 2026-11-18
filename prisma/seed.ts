import 'dotenv/config';
import { PrismaClient } from '../src/generated/prisma/client';
import { validateBootstrapEnvironment } from '../src/config/bootstrap-environment.schema';
import { createDatabaseAdapter } from '../src/prisma/database-adapter';
import { seedFoundation } from './foundation-seed';
import { seedBootstrapAccount, seedDemoAccounts } from './accounts-seed';
import { seedHumanResources } from './hr-seed';
import { seedCurrentWeekScheduleAndLeaves } from './hr-week-seed';
import { seedInventory } from './inventory-seed';

export async function main(): Promise<void> {
  const mode = process.argv[2] ?? 'all';
  if (
    ![
      'all',
      'foundation',
      'bootstrap',
      'demo',
      'hr',
      'hr-week',
      'inventory',
    ].includes(mode)
  )
    throw new Error('Unknown seed mode');
  if (
    mode === 'demo' &&
    process.env.NODE_ENV !== 'development' &&
    process.env.NODE_ENV !== 'test'
  )
    throw new Error('Demo accounts require development or test mode');
  const environment =
    mode === 'all' || mode === 'bootstrap'
      ? validateBootstrapEnvironment(process.env)
      : null;
  const connectionString = environment?.DIRECT_URL ?? process.env.DIRECT_URL;
  if (!connectionString) throw new Error('DIRECT_URL is required');
  const prisma = new PrismaClient({
    adapter: createDatabaseAdapter(
      connectionString,
      process.env.DATABASE_PROVIDER,
    ),
  });
  try {
    await prisma.$transaction(
      async (tx) => {
        if (mode === 'all' || mode === 'foundation') await seedFoundation(tx);
        if (mode === 'all' || mode === 'bootstrap')
          await seedBootstrapAccount(tx, environment!);
        if (mode === 'demo') await seedDemoAccounts(tx);
        if (mode === 'hr') await seedHumanResources(tx);
        if (mode === 'hr-week') await seedCurrentWeekScheduleAndLeaves(tx);
        if (mode === 'inventory') await seedInventory(tx);
      },
      { timeout: 120000 },
    );
    process.stdout.write(`Seed completed: ${mode}.\n`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('prisma/seed.ts'))
  main().catch(() => {
    process.stderr.write(
      'Seed failed. Check configuration and foundation prerequisites. Database details are suppressed.\n',
    );
    process.exitCode = 1;
  });
