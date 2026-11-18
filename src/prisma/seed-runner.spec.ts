import { main } from '../../prisma/seed';
import { seedFoundation } from '../../prisma/foundation-seed';
import {
  seedBootstrapAccount,
  seedDemoAccounts,
} from '../../prisma/accounts-seed';
import { seedHumanResources } from '../../prisma/hr-seed';
import { seedCurrentWeekScheduleAndLeaves } from '../../prisma/hr-week-seed';
import { seedInventory } from '../../prisma/inventory-seed';
import { PrismaClient } from '../generated/prisma/client';
import { createDatabaseAdapter } from './database-adapter';

jest.mock('../generated/prisma/client', () => ({ PrismaClient: jest.fn() }));
jest.mock('./database-adapter', () => ({ createDatabaseAdapter: jest.fn() }));
jest.mock('../../prisma/foundation-seed', () => ({
  seedFoundation: jest.fn(),
}));
jest.mock('../../prisma/accounts-seed', () => ({
  seedBootstrapAccount: jest.fn(),
  seedDemoAccounts: jest.fn(),
}));
jest.mock('../../prisma/hr-seed', () => ({
  seedHumanResources: jest.fn(),
}));
jest.mock('../../prisma/hr-week-seed', () => ({
  seedCurrentWeekScheduleAndLeaves: jest.fn(),
}));
jest.mock('../../prisma/inventory-seed', () => ({
  seedInventory: jest.fn(),
}));

describe('seed runner database selection', () => {
  const originalEnvironment = { ...process.env };
  const originalArgv = process.argv;
  const connectionString = 'postgresql://user:password@localhost:5432/munimuni';
  const transaction = {};
  const database = {
    $transaction: jest.fn(),
    $disconnect: jest.fn(),
  };
  let write: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnvironment,
      DIRECT_URL: connectionString,
      DATABASE_URL: 'postgresql://other:password@runtime.invalid/database',
      BOOTSTRAP_ADMIN_EMAIL: 'owner@example.invalid',
      BOOTSTRAP_ADMIN_PASSWORD: 'configured-password',
      BOOTSTRAP_ADMIN_FIRST_NAME: 'Resort',
      BOOTSTRAP_ADMIN_LAST_NAME: 'Owner',
    };
    delete process.env.DATABASE_PROVIDER;
    process.argv = ['node', 'prisma/seed.ts', 'foundation'];
    database.$transaction.mockImplementation(
      (callback: (tx: unknown) => Promise<unknown>) => callback(transaction),
    );
    database.$disconnect.mockResolvedValue(undefined);
    jest
      .mocked(PrismaClient)
      .mockImplementation(() => database as unknown as PrismaClient);
    write = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  });

  afterEach(() => {
    process.env = { ...originalEnvironment };
    process.argv = originalArgv;
    jest.restoreAllMocks();
  });

  it('passes the direct URL and selected PostgreSQL provider for foundation seeding', async () => {
    process.env.DATABASE_PROVIDER = 'postgres';

    await main();

    expect(createDatabaseAdapter).toHaveBeenCalledWith(
      connectionString,
      'postgres',
    );
    expect(seedFoundation).toHaveBeenCalledWith(transaction);
    expect(seedBootstrapAccount).not.toHaveBeenCalled();
    expect(seedDemoAccounts).not.toHaveBeenCalled();
    expect(database.$disconnect).toHaveBeenCalledTimes(1);
  });

  it('passes an absent provider through for the default Neon path', async () => {
    await main();

    expect(createDatabaseAdapter).toHaveBeenCalledWith(
      connectionString,
      undefined,
    );
  });

  it('runs only the HR seed part when selected', async () => {
    process.argv = ['node', 'prisma/seed.ts', 'hr'];

    await main();

    expect(seedHumanResources).toHaveBeenCalledWith(transaction);
    expect(seedFoundation).not.toHaveBeenCalled();
    expect(seedBootstrapAccount).not.toHaveBeenCalled();
    expect(seedDemoAccounts).not.toHaveBeenCalled();
  });

  it('runs only the current-week HR seed part when selected', async () => {
    process.argv = ['node', 'prisma/seed.ts', 'hr-week'];

    await main();

    expect(seedCurrentWeekScheduleAndLeaves).toHaveBeenCalledWith(transaction);
    expect(seedFoundation).not.toHaveBeenCalled();
    expect(seedBootstrapAccount).not.toHaveBeenCalled();
    expect(seedDemoAccounts).not.toHaveBeenCalled();
    expect(seedHumanResources).not.toHaveBeenCalled();
  });

  it('runs only the inventory seed part when selected', async () => {
    process.argv = ['node', 'prisma/seed.ts', 'inventory'];

    await main();

    expect(seedInventory).toHaveBeenCalledWith(transaction);
    expect(seedFoundation).not.toHaveBeenCalled();
    expect(seedBootstrapAccount).not.toHaveBeenCalled();
    expect(seedDemoAccounts).not.toHaveBeenCalled();
    expect(seedHumanResources).not.toHaveBeenCalled();
    expect(seedCurrentWeekScheduleAndLeaves).not.toHaveBeenCalled();
  });

  it('initializes foundation and bootstrap without creating demo accounts', async () => {
    process.argv = ['node', 'prisma/seed.ts', 'all'];
    process.env.DATABASE_PROVIDER = 'postgres';

    await main();

    expect(seedFoundation).toHaveBeenCalledWith(transaction);
    expect(seedBootstrapAccount).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        BOOTSTRAP_ADMIN_EMAIL: 'owner@example.invalid',
      }),
    );
    expect(seedDemoAccounts).not.toHaveBeenCalled();
    expect(seedHumanResources).not.toHaveBeenCalled();
  });

  it('disconnects and reports no success when initialization fails', async () => {
    database.$transaction.mockRejectedValueOnce(
      new Error('initialization failed'),
    );

    await expect(main()).rejects.toThrow('initialization failed');

    expect(database.$disconnect).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
  });

  it('fails before constructing a client when the direct URL is missing', async () => {
    delete process.env.DIRECT_URL;

    await expect(main()).rejects.toThrow('DIRECT_URL is required');

    expect(PrismaClient).not.toHaveBeenCalled();
    expect(database.$transaction).not.toHaveBeenCalled();
  });
});
