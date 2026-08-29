import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';

describe('SettingsService', () => {
  const record = {
    id: 1,
    dayTourDailyCapacity: 100,
    reservationDepositPercentage: 50,
    reservationPaymentWindowHours: 24,
    createdAt: new Date('2026-08-29T00:00:00.000Z'),
    updatedAt: new Date('2026-08-29T00:00:00.000Z'),
  };
  const database = {
    resortSetting: { findUniqueOrThrow: jest.fn(), update: jest.fn() },
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new SettingsService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    database.resortSetting.findUniqueOrThrow.mockResolvedValue(record);
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        operation(database),
    );
  });

  it('returns the singleton settings record', async () => {
    await expect(service.findOne()).resolves.toEqual({
      dayTourDailyCapacity: 100,
      reservationDepositPercentage: 50,
      reservationPaymentWindowHours: 24,
      updatedAt: '2026-08-29T00:00:00.000Z',
    });
  });

  it('updates settings and records the before and after values', async () => {
    database.resortSetting.update.mockResolvedValue({
      ...record,
      dayTourDailyCapacity: 150,
      updatedAt: new Date('2026-08-29T01:00:00.000Z'),
    });

    await expect(
      service.update(
        { sub: 'user-id' } as never,
        { dayTourDailyCapacity: 150 },
        { ipAddress: '127.0.0.1' },
      ),
    ).resolves.toMatchObject({ dayTourDailyCapacity: 150 });

    expect(audit.record).toHaveBeenCalledWith(
      {
        actorUserId: 'user-id',
        action: 'RESORT_SETTINGS_UPDATED',
        targetType: 'RESORT_SETTINGS',
        targetId: '1',
        details: {
          before: {
            dayTourDailyCapacity: 100,
            reservationDepositPercentage: 50,
            reservationPaymentWindowHours: 24,
          },
          after: {
            dayTourDailyCapacity: 150,
            reservationDepositPercentage: 50,
            reservationPaymentWindowHours: 24,
          },
        },
        context: { ipAddress: '127.0.0.1' },
      },
      database,
    );
  });
});
