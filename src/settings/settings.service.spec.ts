import { Prisma } from '../generated/prisma/client';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';

describe('SettingsService', () => {
  const record = {
    id: 1,
    bookingChangeFee: new Prisma.Decimal(0),
    bookingCancellationFee: new Prisma.Decimal(0),
    bookingChangeCutoffDays: 0,
    bookingCancellationCutoffDays: 0,
    bookingChangePaymentWindowMinutes: 30,
    dayTourDailyCapacity: 100,
    overnightCheckInTime: '14:00',
    overnightCheckOutTime: '12:00',
    dayTourCheckInTime: '08:00',
    dayTourCheckOutTime: '17:00',
    rentalOpeningTime: '06:00',
    rentalCutoffTime: '17:00',
    reservationDepositPercentage: 50,
    createdAt: new Date('2026-08-29T00:00:00.000Z'),
    updatedAt: new Date('2026-08-29T00:00:00.000Z'),
  };
  const database = {
    resortSetting: { findUniqueOrThrow: jest.fn(), update: jest.fn() },
    bookingExtra: { findFirst: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new SettingsService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    database.resortSetting.findUniqueOrThrow.mockResolvedValue(record);
    database.bookingExtra.findFirst.mockResolvedValue(null);
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        operation(database),
    );
  });

  it.each([
    { rentalOpeningTime: '18:00' },
    { rentalCutoffTime: '05:00' },
    { rentalOpeningTime: '17:00' },
  ])('rejects inverted or empty rental windows %j', async (dto) => {
    await expect(
      service.update({ sub: 'user-id' } as never, dto, {}),
    ).rejects.toThrow('Rental opening must be before cutoff');
    expect(database.resortSetting.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns the singleton settings record', async () => {
    await expect(service.findOne()).resolves.toEqual({
      bookingChangeFee: '0.00',
      bookingCancellationFee: '0.00',
      bookingChangeCutoffDays: 0,
      bookingCancellationCutoffDays: 0,
      bookingChangePaymentWindowMinutes: 30,
      dayTourDailyCapacity: 100,
      overnightCheckInTime: '14:00',
      overnightCheckOutTime: '12:00',
      dayTourCheckInTime: '08:00',
      dayTourCheckOutTime: '17:00',
      rentalOpeningTime: '06:00',
      rentalCutoffTime: '17:00',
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

    expect(database.resortSetting.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: {
        bookingChangeFee: undefined,
        bookingCancellationFee: undefined,
        bookingChangeCutoffDays: undefined,
        bookingCancellationCutoffDays: undefined,
        bookingChangePaymentWindowMinutes: undefined,
        dayTourDailyCapacity: 150,
        overnightCheckInTime: undefined,
        overnightCheckOutTime: undefined,
        dayTourCheckInTime: undefined,
        dayTourCheckOutTime: undefined,
        rentalOpeningTime: undefined,
        rentalCutoffTime: undefined,
      },
    });

    expect(audit.record).toHaveBeenCalledWith(
      {
        actorUserId: 'user-id',
        action: 'RESORT_SETTINGS_UPDATED',
        targetType: 'RESORT_SETTINGS',
        details: {
          before: {
            bookingChangeFee: '0.00',
            bookingCancellationFee: '0.00',
            bookingChangeCutoffDays: 0,
            bookingCancellationCutoffDays: 0,
            bookingChangePaymentWindowMinutes: 30,
            dayTourDailyCapacity: 100,
            overnightCheckInTime: '14:00',
            overnightCheckOutTime: '12:00',
            dayTourCheckInTime: '08:00',
            dayTourCheckOutTime: '17:00',
            rentalOpeningTime: '06:00',
            rentalCutoffTime: '17:00',
          },
          after: {
            bookingChangeFee: '0.00',
            bookingCancellationFee: '0.00',
            bookingChangeCutoffDays: 0,
            bookingCancellationCutoffDays: 0,
            bookingChangePaymentWindowMinutes: 30,
            dayTourDailyCapacity: 150,
            overnightCheckInTime: '14:00',
            overnightCheckOutTime: '12:00',
            dayTourCheckInTime: '08:00',
            dayTourCheckOutTime: '17:00',
            rentalOpeningTime: '06:00',
            rentalCutoffTime: '17:00',
          },
        },
        context: { ipAddress: '127.0.0.1' },
      },
      database,
    );
  });
  it('rejects a partial time edit that reverses the stored day-tour window before any write', async () => {
    await expect(
      service.update(
        { sub: 'user-id' } as never,
        { dayTourCheckInTime: '18:00' },
        {},
      ),
    ).rejects.toThrow('Day-tour check-in must be before check-out');
    expect(database.$queryRaw).toHaveBeenCalledTimes(1);
    expect(database.resortSetting.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('updates a valid overnight clock without imposing same-day order', async () => {
    database.resortSetting.update.mockResolvedValue({
      ...record,
      overnightCheckInTime: '15:00',
    });
    await expect(
      service.update(
        { sub: 'user-id' } as never,
        { overnightCheckInTime: '15:00' },
        {},
      ),
    ).resolves.toMatchObject({ overnightCheckInTime: '15:00' });
    expect(database.resortSetting.update).toHaveBeenCalled();
    expect(database.bookingExtra.findFirst).toHaveBeenCalledWith({
      where: {
        status: 'ACTIVE',
        effect: 'EARLY_CHECK_IN',
        earlyCheckInTime: { gte: '15:00' },
      },
      select: { name: true },
    });
  });

  it('rejects a schedule that invalidates an active early check-in extra', async () => {
    database.bookingExtra.findFirst.mockResolvedValue({
      name: 'Early Check-in',
    });

    await expect(
      service.update(
        { sub: 'user-id' } as never,
        { overnightCheckInTime: '09:00' },
        {},
      ),
    ).rejects.toThrow(
      'Overnight schedule conflicts with active booking extra: Early Check-in',
    );
    expect(database.resortSetting.update).not.toHaveBeenCalled();
  });
});
