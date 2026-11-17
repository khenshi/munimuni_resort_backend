import { Prisma } from '../generated/prisma/client';
import { seedFoundation } from '../../prisma/foundation-seed';
import {
  seedBootstrapAccount,
  seedDemoAccounts,
} from '../../prisma/accounts-seed';
import {
  main as reset,
  missingCoverageValues,
  parseDemoBaseDate,
  preparePreservedGalleryRow,
  seedNotificationFixtures,
} from '../../prisma/reset-testing';

jest.mock('argon2', () => ({
  argon2id: 2,
  hash: jest.fn().mockResolvedValue('hashed'),
}));

describe('Seed responsibilities and reset guards', () => {
  const original = { ...process.env };
  const argv = process.argv;
  afterEach(() => {
    process.env = { ...original };
    process.argv = argv;
    jest.restoreAllMocks();
  });
  const environment = {
    DIRECT_URL: 'postgresql://user:password@example.invalid/testing',
    BOOTSTRAP_ADMIN_EMAIL: 'bootstrap@example.invalid',
    BOOTSTRAP_ADMIN_PASSWORD: 'configured-password',
    BOOTSTRAP_ADMIN_FIRST_NAME: 'Initial',
    BOOTSTRAP_ADMIN_LAST_NAME: 'Admin',
  };

  it('seeds only foundational records and preserves settings and extra grants', async () => {
    const db = {
      permission: {
        upsert: jest
          .fn()
          .mockImplementation(({ where }: { where: { key: string } }) => ({
            id: where.key,
            key: where.key,
          })),
      },
      role: { upsert: jest.fn().mockResolvedValue({ id: 'role' }) },
      rolePermission: { createMany: jest.fn() },
      resortSetting: { upsert: jest.fn() },
      housekeepingInventoryLocation: { upsert: jest.fn() },
      housekeepingMaterialUnit: { upsert: jest.fn() },
      housekeepingTaskType: { upsert: jest.fn() },
      accommodationUnit: { findMany: jest.fn().mockResolvedValue([]) },
      user: { create: jest.fn() },
      reservation: { create: jest.fn() },
    };
    await seedFoundation(db as unknown as Prisma.TransactionClient);
    expect(db.rolePermission.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true }),
    );
    expect(db.resortSetting.upsert).toHaveBeenCalledWith({
      where: { id: 1 },
      update: {},
      create: { id: 1, checkoutHoldMinutes: 10 },
    });
    expect(db.user.create).not.toHaveBeenCalled();
    expect(db.reservation.create).not.toHaveBeenCalled();
  });

  it('does not replace an existing superadmin or reset its password', async () => {
    const db = {
      user: {
        findFirst: jest.fn().mockResolvedValue({ id: 'existing' }),
        create: jest.fn(),
      },
      staffProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'profile' }),
      },
    };
    await seedBootstrapAccount(
      db as unknown as Prisma.TransactionClient,
      environment,
    );
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('creates the bootstrap account using configured credentials', async () => {
    const db = {
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'new-user',
          firstName: environment.BOOTSTRAP_ADMIN_FIRST_NAME,
          lastName: environment.BOOTSTRAP_ADMIN_LAST_NAME,
          email: environment.BOOTSTRAP_ADMIN_EMAIL,
        }),
      },
      role: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'superadmin' }),
      },
      staffProfile: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'profile',
          employeeNumber: 'BOOTSTRAP-SUPERADMIN',
          employmentType: 'REGULAR',
          status: 'ACTIVE',
          version: 1,
        }),
      },
      staffDepartment: {
        upsert: jest.fn().mockResolvedValue({ id: 'department' }),
      },
      staffJobTitle: {
        upsert: jest.fn().mockResolvedValue({ id: 'job-title' }),
      },
      staffHistory: {
        create: jest.fn(),
      },
    };
    await seedBootstrapAccount(
      db as unknown as Prisma.TransactionClient,
      environment,
    );
    expect(db.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: environment.BOOTSTRAP_ADMIN_EMAIL,
        passwordHash: 'hashed',
        mustChangePassword: true,
      }) as unknown,
    });
    expect(db.staffProfile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        employeeNumber: 'BOOTSTRAP-SUPERADMIN',
        userId: 'new-user',
      }) as unknown,
    });
  });

  it('rejects a bootstrap email owned by a different account', async () => {
    const db = {
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue({ id: 'other' }),
      },
    };
    await expect(
      seedBootstrapAccount(
        db as unknown as Prisma.TransactionClient,
        environment,
      ),
    ).rejects.toThrow('non-superadmin');
  });

  it('creates the seven existing demo accounts without updating existing accounts', async () => {
    process.env.NODE_ENV = 'test';
    const db = {
      role: {
        findMany: jest
          .fn()
          .mockResolvedValue(
            [
              'SUPERADMIN',
              'ADMIN',
              'MANAGER',
              'FRONT_DESK',
              'HOUSEKEEPING',
            ].map((key) => ({ id: key, key })),
          ),
      },
      user: {
        upsert: jest.fn().mockResolvedValue({
          id: 'account',
          email: 'superadmin@test.munimuni.local',
          firstName: 'Demo',
          lastName: 'Superadmin',
        }),
      },
      staffProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'profile' }),
      },
    };
    await seedDemoAccounts(db as unknown as Prisma.TransactionClient);
    expect(db.user.upsert).toHaveBeenCalledTimes(7);
    for (const [args] of db.user.upsert.mock.calls as [{ update: unknown }][])
      expect(args.update).toEqual({});
  });

  it('rejects demo accounts in production before database access', async () => {
    process.env.NODE_ENV = 'production';
    await expect(
      seedDemoAccounts({} as Prisma.TransactionClient),
    ).rejects.toThrow('development or test');
  });

  it('rejects reset without acknowledgement and in production', async () => {
    process.argv = ['node', 'reset-testing.ts'];
    process.env.NODE_ENV = 'production';
    process.env.TEST_DATABASE_RESET = 'YES';
    await expect(reset()).rejects.toThrow('Never use a production database');
    process.env.NODE_ENV = 'test';
    delete process.env.TEST_DATABASE_RESET;
    await expect(reset()).rejects.toThrow('TEST_DATABASE_RESET=YES');
  });

  it('requires exact target acknowledgement before connecting', async () => {
    process.argv = ['node', 'reset-testing.ts'];
    process.env.NODE_ENV = 'test';
    process.env.TEST_DATABASE_RESET = 'YES';
    process.env.DIRECT_URL = environment.DIRECT_URL;
    process.env.TEST_DATABASE_RESET_TARGET = 'other.invalid/testing';
    await expect(reset()).rejects.toThrow(
      'Set TEST_DATABASE_RESET_TARGET=example.invalid/testing',
    );
  });

  it('previews without connecting or exposing credentials', async () => {
    process.argv = ['node', 'reset-testing.ts', '--preview'];
    process.env.DIRECT_URL = environment.DIRECT_URL;
    process.env.DEMO_BASE_DATE = '2026-12-01';
    const write = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    await reset();
    expect(write).toHaveBeenCalledWith(
      'Reset target: example.invalid/testing\nDemo base date: 2026-12-01\nNo database connection or changes made.\n',
    );
  });
  it('parses an explicit Manila presentation date without timezone drift', () => {
    expect(parseDemoBaseDate('2026-12-01').toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
  });
  it('defaults to the current Manila calendar date', () => {
    expect(
      parseDemoBaseDate(undefined, new Date('2026-12-01T16:00:00.000Z'))
        .toISOString()
        .slice(0, 10),
    ).toBe('2026-12-02');
  });
  it.each(['2026-2-01', '2026-02-30', 'not-a-date'])(
    'rejects invalid DEMO_BASE_DATE value %s',
    (value) => {
      expect(() => parseDemoBaseDate(value)).toThrow('DEMO_BASE_DATE');
    },
  );
  it('reports every status below the minimum coverage threshold', () => {
    expect(
      missingCoverageValues(
        ['ACTIVE', 'INACTIVE', 'MAINTENANCE'],
        new Map([
          ['ACTIVE', 2],
          ['INACTIVE', 1],
          ['MAINTENANCE', 0],
        ]),
      ),
    ).toEqual(['INACTIVE', 'MAINTENANCE']);
  });
  it('preserves image content while replacing provider ownership', () => {
    const row = {
      id: 'image',
      url: 'https://example.invalid/photo.jpg',
      width: 800,
      parent_name: 'Original',
      provider_asset_id: 'original',
      public_id: 'original',
    };
    preparePreservedGalleryRow(row);
    expect(row).toMatchObject({
      url: 'https://example.invalid/photo.jpg',
      width: 800,
      provider_asset_id: expect.stringMatching(/^test-reused-/) as unknown,
      public_id: expect.stringMatching(/^munimuni\/test-reused\//) as unknown,
    });
    expect(row).not.toHaveProperty('parent_name');
  });

  it('propagates transaction failure and disconnects without reporting success', async () => {
    process.argv = ['node', 'reset-testing.ts'];
    process.env.NODE_ENV = 'test';
    process.env.TEST_DATABASE_RESET = 'YES';
    process.env.DIRECT_URL = environment.DIRECT_URL;
    process.env.TEST_DATABASE_RESET_TARGET = 'example.invalid/testing';
    const db = {
      $transaction: jest.fn().mockRejectedValue(new Error('fixture failure')),
      $disconnect: jest.fn(),
    };
    const write = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    await expect(
      reset(
        () =>
          db as unknown as Pick<
            import('../generated/prisma/client').PrismaClient,
            '$transaction' | '$disconnect'
          >,
      ),
    ).rejects.toThrow('fixture failure');
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 300000,
      maxWait: 10000,
    });
    expect(db.$disconnect).toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
  it('seeds notification status coverage with expired or terminal deliveries that cannot send live email', async () => {
    process.env.NODE_ENV = 'test';
    const db = { notificationEvent: { create: jest.fn() } };
    await seedNotificationFixtures(
      db as unknown as Prisma.TransactionClient,
      'reservation',
      'user',
      ['superadmin'],
    );
    const calls = db.notificationEvent.create.mock.calls as [
      {
        data: {
          inbox: { create: { userId: string }[] };
          delivery: {
            create: {
              status: string;
              createdAt: Date;
              leaseId: string | null;
              leaseUntil: Date | null;
            };
          };
        };
      },
    ][];
    expect(calls.map(([input]) => input.data.delivery.create.status)).toEqual([
      'PENDING',
      'SENDING',
      'ACCEPTED',
      'FAILED',
      'PENDING',
      'SENDING',
      'ACCEPTED',
      'FAILED',
    ]);
    expect(calls[0]?.[0].data.inbox.create.map(({ userId }) => userId)).toEqual(
      ['user', 'superadmin'],
    );
    for (const [input] of calls)
      expect(
        Date.now() - input.data.delivery.create.createdAt.getTime(),
      ).toBeGreaterThan(23 * 60 * 60 * 1000);
    process.env.NODE_ENV = 'production';
    await expect(
      seedNotificationFixtures(
        db as unknown as Prisma.TransactionClient,
        'reservation',
        'user',
      ),
    ).rejects.toThrow('development or test mode');
  });
});
