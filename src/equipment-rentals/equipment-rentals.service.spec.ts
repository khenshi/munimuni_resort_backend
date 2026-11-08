import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { SettingsService } from '../settings/settings.service';
import { EquipmentRentalsService } from './equipment-rentals.service';
import {
  ListEquipmentRentalsQueryDto,
  IssueEquipmentRentalDto,
} from './dto/equipment-rentals.dto';
import { RENTAL_EXAMPLE } from './equipment-rentals.examples';
import { calculateRentalPurchase } from './rental-rate';
const id = RENTAL_EXAMPLE.equipmentTypeId;
const actor = { sub: RENTAL_EXAMPLE.issuedByUserId } as never;
const input = () =>
  IssueEquipmentRentalDto.schema.parse({
    reservationId: RENTAL_EXAMPLE.reservationId,
    equipmentTypeId: id,
    quantity: 1,
    blocks: 1,
    expectedRate: {
      pricingMode: 'PER_INTERVAL',
      price: '50.00',
      intervalMinutes: 3,
    },
    payment: { amount: '50.00', method: 'CASH' },
    idempotencyKey: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  });
function typeFixture() {
  return {
    id,
    name: 'Kayak',
    status: 'ACTIVE',
    rentalPrice: new Prisma.Decimal('50.00'),
    rentalIntervalMinutes: 3,
    pricingMode: 'PER_INTERVAL',
    trackingMode: 'INDIVIDUAL',
    totalQuantity: 2,
    unavailableQuantity: 0,
  };
}
function rentalFixture() {
  return {
    ...RENTAL_EXAMPLE,
    issuedAt: new Date(RENTAL_EXAMPLE.issuedAt),
    dueAt: new Date(RENTAL_EXAMPLE.dueAt),
    serviceDate: new Date('2026-09-13T00:00:00Z'),
    returnedAt: null,
    returnedByUserId: null,
    returnAssessment: null,
    assets: RENTAL_EXAMPLE.equipmentAssetIds.map((equipmentAssetId) => ({
      equipmentAssetId,
    })),
    charges: RENTAL_EXAMPLE.charges.map((charge) => ({
      ...charge,
      amount: new Prisma.Decimal(charge.amount),
    })),
    payments: RENTAL_EXAMPLE.payments.map((payment) => ({
      ...payment,
      amount: new Prisma.Decimal(payment.amount),
      receivedAt: new Date(payment.receivedAt),
      voidedAt: null,
    })),
    idempotencyFingerprint: '',
    quantity: 1,
    returnedQuantity: 0,
  };
}
describe('Paid on-site issuance (mocked persistence)', () => {
  let type = typeFixture(),
    rentals: ReturnType<typeof rentalFixture>[] = [],
    occupied = false,
    tail = Promise.resolve();
  const db = {
    reservation: { findUnique: jest.fn() },
    equipmentType: { findUnique: jest.fn() },
    equipmentAsset: { findMany: jest.fn(), count: jest.fn() },
    equipmentRental: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
    },
    equipmentRentalPayment: { create: jest.fn() },
    payment: { create: jest.fn() },
    equipmentRentalAssetOccupancy: { createMany: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const settings = { get: jest.fn() },
    audit = { record: jest.fn() },
    accounts = {
      resolveForPayment: jest.fn().mockResolvedValue({
        receivingAccountId: null,
        receivingAccountSnapshot: null,
      }),
    };
  const service = new EquipmentRentalsService(
    db as unknown as PrismaService,
    audit as unknown as AuditService,
    settings as unknown as SettingsService,
    accounts as never,
  );
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(RENTAL_EXAMPLE.issuedAt) });
    jest.resetAllMocks();
    accounts.resolveForPayment.mockResolvedValue({
      receivingAccountId: null,
      receivingAccountSnapshot: null,
    });
    type = typeFixture();
    rentals = [];
    occupied = false;
    tail = Promise.resolve();
    settings.get.mockResolvedValue({
      rentalOpeningTime: '06:00',
      rentalCutoffTime: '17:00',
    });
    db.reservation.findUnique.mockResolvedValue({ status: 'CHECKED_IN' });
    db.equipmentType.findUnique.mockImplementation(() => Promise.resolve(type));
    db.equipmentAsset.findMany.mockImplementation(() =>
      Promise.resolve(
        occupied ? [] : [{ id: RENTAL_EXAMPLE.equipmentAssetIds[0] }],
      ),
    );
    db.equipmentAsset.count.mockResolvedValue(1);
    db.payment.create.mockResolvedValue({ id: 'ledger-payment-id' });
    db.equipmentRentalPayment.create.mockResolvedValue({
      id: 'rental-payment-id',
    });
    db.equipmentRental.findUnique.mockImplementation(
      ({ where }: { where: { idempotencyKey?: string; id?: string } }) =>
        Promise.resolve(
          where.id
            ? (rentals.find((row) => row.id === where.id) ?? null)
            : (rentals.find(
                (row) =>
                  row.idempotencyFingerprint &&
                  row.reference === where.idempotencyKey,
              ) ?? null),
        ),
    );
    db.equipmentRental.findMany.mockImplementation(() =>
      Promise.resolve(rentals),
    );
    db.equipmentRental.create.mockImplementation(
      ({
        data,
      }: {
        data: {
          idempotencyKey: string;
          idempotencyFingerprint: string;
          quantity: number;
          charges: {
            create: {
              rateSnapshot: ReturnType<typeof calculateRentalPurchase>;
            };
          };
        };
      }) => {
        const rate = data.charges.create.rateSnapshot;
        const row = {
          ...rentalFixture(),
          reference: data.idempotencyKey,
          idempotencyFingerprint: data.idempotencyFingerprint,
          quantity: data.quantity,
          charges: rentalFixture().charges.map((charge) => ({
            ...charge,
            amount: new Prisma.Decimal(rate.amount),
            rateSnapshot: {
              ...rate,
              intervalMinutes: rate.intervalMinutes ?? 0,
            },
          })),
          payments: rentalFixture().payments.map((payment) => ({
            ...payment,
            amount: new Prisma.Decimal(rate.amount),
          })),
        };
        rentals.push(row);
        return Promise.resolve(row);
      },
    );
    db.equipmentRentalAssetOccupancy.createMany.mockImplementation(() => {
      occupied = true;
      return Promise.resolve({ count: 1 });
    });
    // Simulates serialization and rollback only, not actual PostgreSQL locks.
    db.$transaction.mockImplementation(
      (operation: (tx: typeof db) => Promise<unknown>) => {
        const work = tail.then(async () => {
          const before = [...rentals],
            oldOccupied = occupied;
          try {
            return await operation(db);
          } catch (error) {
            rentals = before;
            occupied = oldOccupied;
            throw error;
          }
        });
        tail = work.then(
          () => undefined,
          () => undefined,
        );
        return work;
      },
    );
  });
  afterEach(() => jest.useRealTimers());
  it('atomically records full rental payment, purchased rate and asset ownership', async () => {
    expect(await service.issue(actor, input(), {})).toMatchObject({
      quantity: 1,
      paymentSummary: {
        chargedAmount: '50.00',
        paidAmount: '50.00',
        balanceDue: '0.00',
      },
      dueAt: RENTAL_EXAMPLE.dueAt,
    });
    expect(db.equipmentRentalAssetOccupancy.createMany).toHaveBeenCalledTimes(
      1,
    );
    type PaymentCreateArgs = {
      data: { equipmentRentalId: string; purpose: string };
    };
    const paymentCall = db.payment.create.mock.calls[0] as unknown as [
      PaymentCreateArgs,
    ];
    expect(paymentCall[0].data).toMatchObject({
      equipmentRentalId: RENTAL_EXAMPLE.id,
      purpose: 'EQUIPMENT_RENTAL',
    });
    type RentalPaymentCreateArgs = {
      data: { rentalId: string; ledgerPaymentId: string };
    };
    const rentalPaymentCall = db.equipmentRentalPayment.create.mock
      .calls[0] as unknown as [RentalPaymentCreateArgs];
    expect(rentalPaymentCall[0].data).toMatchObject({
      rentalId: RENTAL_EXAMPLE.id,
      ledgerPaymentId: 'ledger-payment-id',
    });
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(db.$queryRaw).toHaveBeenCalled();
    const calls = audit.record.mock.calls as unknown[][];
    expect(JSON.stringify(calls)).not.toContain('externalReference');
  });
  it('stores the selected account snapshot for an online rental payment', async () => {
    accounts.resolveForPayment.mockResolvedValueOnce({
      receivingAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
      receivingAccountSnapshot: {
        institution: 'Example Wallet',
        method: 'E_WALLET',
        accountName: 'Example Resort',
        accountNumber: 'EXAMPLE-ONLY',
      },
    });
    const dto = input();
    const online = {
      ...dto,
      payment: {
        ...dto.payment,
        method: 'E_WALLET' as const,
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: 'RENT-ONLINE-1',
      },
    };
    await service.issue(actor, online, {});
    expect(db.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          receivingAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
          receivingAccountSnapshot: expect.objectContaining({
            method: 'E_WALLET',
          }) as unknown,
        }) as unknown,
      }),
    );
  });
  it('preserves the original issuance on retries even after closing/catalog edits', async () => {
    const first = await service.issue(actor, input(), {});
    type.rentalPrice = new Prisma.Decimal('20.00');
    jest.setSystemTime(new Date('2026-09-13T10:00:00Z'));
    expect(await service.issue(actor, input(), {})).toEqual(first);
    expect(db.equipmentRental.create).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
    await expect(
      service.issue(actor, { ...input(), quantity: 2 }, {}),
    ).rejects.toThrow('Idempotency key');
  });
  it.each(['CONFIRMED', 'CHECKED_OUT', 'PENDING'])(
    'rejects %s guests before any payment or inventory write',
    async (status) => {
      db.reservation.findUnique.mockResolvedValue({ status });
      await expect(service.issue(actor, input(), {})).rejects.toThrow(
        'Only checked-in',
      );
      expect(db.equipmentRental.create).not.toHaveBeenCalled();
    },
  );
  it.each(['0.01', '49.00', '51.00'])(
    'rejects a non-full amount %s',
    async (amount) => {
      await expect(
        service.issue(
          actor,
          { ...input(), payment: { amount, method: 'CASH' } },
          {},
        ),
      ).rejects.toThrow('Exact full');
      expect(rentals).toHaveLength(0);
      expect(occupied).toBe(false);
    },
  );
  it('rejects stale price and time intervals and inactive equipment', async () => {
    type.rentalIntervalMinutes = 10;
    await expect(service.issue(actor, input(), {})).rejects.toThrow(
      'rate changed',
    );
    type = typeFixture();
    type.status = 'INACTIVE';
    await expect(service.issue(actor, input(), {})).rejects.toThrow(
      'not available',
    );
  });
  it('rejects time crossing the cutoff, opening/closing violations and unavailable assets', async () => {
    jest.setSystemTime(new Date('2026-09-13T08:58:00Z'));
    await expect(service.issue(actor, input(), {})).rejects.toThrow(
      'exceeds cutoff',
    );
    jest.setSystemTime(new Date('2026-09-13T09:00:00Z'));
    await expect(service.issue(actor, input(), {})).rejects.toThrow(
      'Outside rental',
    );
    jest.setSystemTime(new Date(RENTAL_EXAMPLE.issuedAt));
    occupied = true;
    await expect(service.issue(actor, input(), {})).rejects.toThrow(
      'unavailable',
    );
    expect(rentals).toHaveLength(0);
  });
  it('protects quantity issuance without changing physical stock', async () => {
    type.trackingMode = 'QUANTITY';
    const dto = {
      ...input(),
      quantity: 2,
      payment: { amount: '100.00', method: 'CASH' as const },
    };
    await service.issue(actor, dto, {});
    expect(type.totalQuantity).toBe(2);
    expect(type.unavailableQuantity).toBe(0);
    expect(db.equipmentRentalAssetOccupancy.createMany).not.toHaveBeenCalled();
    await expect(
      service.issue(
        actor,
        { ...input(), idempotencyKey: 'd629857b-f83f-4a26-83c4-8da9ca947dc2' },
        {},
      ),
    ).rejects.toThrow('Insufficient');
  });
  it('rolls back rental/payment/ownership when audit fails', async () => {
    audit.record.mockRejectedValue(new Error('audit failure'));
    await expect(service.issue(actor, input(), {})).rejects.toThrow(
      'audit failure',
    );
    expect(rentals).toHaveLength(0);
    expect(occupied).toBe(false);
  });
  it('simulates competing rentals for the same physical asset', async () => {
    const result = await Promise.allSettled([
      service.issue(actor, input(), {}),
      service.issue(
        actor,
        { ...input(), idempotencyKey: 'd629857b-f83f-4a26-83c4-8da9ca947dc2' },
        {},
      ),
    ]);
    expect(result.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
    expect(rentals).toHaveLength(1);
  });
  it('returns operational availability without creating holds or payments', async () => {
    expect(await service.availability(id)).toMatchObject({
      availableQuantity: 1,
      rentable: true,
      withinOperatingHours: true,
      rate: input().expectedRate,
    });
    expect(db.equipmentRental.create).not.toHaveBeenCalled();
  });
  it('reports an inactive type as unavailable without clearing the catalog rate', async () => {
    type.status = 'INACTIVE';
    expect(await service.availability(id)).toMatchObject({
      availableQuantity: 0,
      rentable: false,
      rate: null,
    });
    expect(type.rentalPrice.toFixed(2)).toBe('50.00');
  });
  it('keeps rental eligibility separate from operating hours and stock', async () => {
    jest.setSystemTime(new Date('2026-09-13T09:00:00Z'));
    db.equipmentAsset.count.mockResolvedValue(0);
    expect(await service.availability(id)).toMatchObject({
      rentable: true,
      withinOperatingHours: false,
      availableQuantity: 0,
      rate: input().expectedRate,
    });
  });
  it('converts database uniqueness errors into a reviewable conflict', async () => {
    db.equipmentRentalAssetOccupancy.createMany.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique', {
        code: 'P2002',
        clientVersion: '7',
      }),
    );
    await expect(service.issue(actor, input(), {})).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(rentals).toHaveLength(0);
  });
});

describe('Rental staff queues', () => {
  afterEach(() => jest.useRealTimers());
  it.each(['true', 'false'])(
    'filters overdue=%s before counting and pagination at the paid due boundary',
    async (overdue) => {
      jest.useFakeTimers().setSystemTime(new Date(RENTAL_EXAMPLE.dueAt));
      const findMany = jest
        .fn<
          Promise<ReturnType<typeof rentalFixture>[]>,
          [Prisma.EquipmentRentalFindManyArgs]
        >()
        .mockResolvedValue([rentalFixture()]);
      const count = jest.fn().mockResolvedValue(21);
      const transaction = jest.fn(
        (
          callback: (tx: {
            equipmentRental: { findMany: typeof findMany; count: typeof count };
          }) => Promise<unknown>,
          options?: unknown,
        ) => {
          expect(options).toEqual({ isolationLevel: 'RepeatableRead' });
          return callback({ equipmentRental: { findMany, count } });
        },
      );
      const service = new EquipmentRentalsService(
        { $transaction: transaction } as unknown as PrismaService,
        {} as AuditService,
        {} as SettingsService,
        {} as never,
      );
      const query = ListEquipmentRentalsQueryDto.schema.parse({
        overdue,
        page: '2',
        limit: '20',
        from: '2026-09-13',
        to: '2026-09-13',
        reservationId: RENTAL_EXAMPLE.reservationId,
        equipmentTypeId: id,
        search: 'Kayak',
      });
      const result = await service.findAll(query);
      const where = findMany.mock.calls[0][0].where!;
      expect(where).toMatchObject({
        status: 'ISSUED',
        reservationId: RENTAL_EXAMPLE.reservationId,
        equipmentTypeId: id,
        dueAt:
          overdue === 'true'
            ? { lte: new Date(RENTAL_EXAMPLE.dueAt) }
            : { gt: new Date(RENTAL_EXAMPLE.dueAt) },
        serviceDate: {
          gte: new Date('2026-09-13T00:00:00Z'),
          lte: new Date('2026-09-13T00:00:00Z'),
        },
      });
      expect(where.OR).toHaveLength(2);
      expect(count).toHaveBeenCalledWith({ where });
      expect(findMany.mock.calls[0][0]).toMatchObject({
        skip: 20,
        take: 20,
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
      });
      expect(result.pagination).toEqual({
        page: 2,
        limit: 20,
        total: 21,
        totalPages: 2,
      });
      expect(result.data[0].paymentSummary).toEqual(
        RENTAL_EXAMPLE.paymentSummary,
      );
      expect(transaction.mock.calls[0][1]).toEqual({
        isolationLevel: 'RepeatableRead',
      });
    },
  );
  it('rejects incompatible queues, reversed dates and invalid pagination', () => {
    for (const query of [
      { status: 'RETURNED', overdue: 'false' },
      { overdue: 'yes' },
      { from: '2026-09-14', to: '2026-09-13' },
      { limit: '101' },
      { page: '0' },
      { from: '2026-02-30' },
    ]) {
      expect(ListEquipmentRentalsQueryDto.schema.safeParse(query).success).toBe(
        false,
      );
    }
  });
  it('allows returned history without imposing an overdue or date filter', async () => {
    const findMany = jest
        .fn<
          Promise<ReturnType<typeof rentalFixture>[]>,
          [Prisma.EquipmentRentalFindManyArgs]
        >()
        .mockResolvedValue([]),
      count = jest.fn().mockResolvedValue(0);
    const service = new EquipmentRentalsService(
      {
        $transaction: (
          callback: (tx: {
            equipmentRental: { findMany: typeof findMany; count: typeof count };
          }) => Promise<unknown>,
        ) => callback({ equipmentRental: { findMany, count } }),
      } as unknown as PrismaService,
      {} as AuditService,
      {} as SettingsService,
      {} as never,
    );
    expect(
      await service.findAll(
        ListEquipmentRentalsQueryDto.schema.parse({ status: 'RETURNED' }),
      ),
    ).toEqual({
      data: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    expect(findMany.mock.calls[0][0].where).toEqual({
      status: 'RETURNED',
      reservationId: undefined,
      equipmentTypeId: undefined,
    });
  });
});
