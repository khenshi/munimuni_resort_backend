import type { AccessTokenPayload } from '../auth/auth.types';
import { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { SettingsService } from '../settings/settings.service';
import { EquipmentRentalOperationsService } from './equipment-rental-operations.service';
import type { EquipmentRentalsService } from './equipment-rentals.service';
import { RENTAL_EXAMPLE } from './equipment-rentals.examples';
import {
  rentalPaymentSummary,
  outstandingRentalBlockers,
} from './rental-summary';
import {
  ReturnEquipmentRentalDto,
  AddEquipmentRentalChargeDto,
  ExtendEquipmentRentalDto,
  RecordEquipmentRentalPaymentDto,
  VoidEquipmentRentalPaymentDto,
} from './dto/equipment-rentals.dto';
type Rental = Prisma.EquipmentRentalGetPayload<{
  include: { assets: true; charges: true; payments: true };
}>;
const id = RENTAL_EXAMPLE.id,
  assetId = RENTAL_EXAMPLE.equipmentAssetIds[0];
const actor = { sub: RENTAL_EXAMPLE.issuedByUserId } as AccessTokenPayload;
const key = 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  otherKey = 'a397bdf8-32ec-4d98-a6a8-48d93564934c';
function fixture(): Rental {
  return {
    ...RENTAL_EXAMPLE,
    createdAt: new Date(RENTAL_EXAMPLE.issuedAt),
    updatedAt: new Date(RENTAL_EXAMPLE.issuedAt),
    issuedAt: new Date(RENTAL_EXAMPLE.issuedAt),
    dueAt: new Date(RENTAL_EXAMPLE.dueAt),
    serviceDate: new Date('2026-09-13T00:00:00Z'),
    returnedAt: null,
    returnIdempotencyKey: null,
    returnIdempotencyFingerprint: null,
    returnAssessment: null,
    assets: [
      {
        rentalId: id,
        equipmentAssetId: assetId,
        equipmentTypeId: RENTAL_EXAMPLE.equipmentTypeId,
      },
    ],
    charges: RENTAL_EXAMPLE.charges.map((row) => ({
      ...row,
      rentalId: id,
      amount: new Prisma.Decimal(row.amount),
      recordedByUserId: actor.sub,
      createdAt: new Date(RENTAL_EXAMPLE.issuedAt),
      idempotencyKey: otherKey,
      idempotencyFingerprint: 'initial',
    })),
    payments: RENTAL_EXAMPLE.payments.map((row) => ({
      ...row,
      rentalId: id,
      amount: new Prisma.Decimal(row.amount),
      receivedAt: new Date(row.receivedAt),
      recordedByUserId: actor.sub,
      createdAt: new Date(row.receivedAt),
      voidedAt: null,
      voidedByUserId: null,
      voidReason: null,
      voidIdempotencyKey: null,
      voidIdempotencyFingerprint: null,
      idempotencyKey: otherKey,
      idempotencyFingerprint: 'initial',
    })),
  } as unknown as Rental;
}
function typeFixture() {
  return {
    id: RENTAL_EXAMPLE.equipmentTypeId,
    status: 'ACTIVE',
    rentalPrice: new Prisma.Decimal('50'),
    rentalIntervalMinutes: 3,
    pricingMode: 'PER_INTERVAL',
    totalQuantity: 1,
    unavailableQuantity: 0,
  };
}
const returning = (condition: 'GOOD' | 'DAMAGED' = 'GOOD') =>
  ReturnEquipmentRentalDto.schema.parse({
    assetConditions: [{ equipmentAssetId: assetId, condition }],
    idempotencyKey: key,
  });
const extension = () =>
  ExtendEquipmentRentalDto.schema.parse({
    blocks: 1,
    expectedDueAt: RENTAL_EXAMPLE.dueAt,
    expectedRate: {
      price: '50.00',
      pricingMode: 'PER_INTERVAL',
      intervalMinutes: 3,
    },
    payment: { amount: '50.00', method: 'CASH' },
    idempotencyKey: key,
  });
describe('Rental returns and financial operations (mocked persistence)', () => {
  it.each(['NEW', 'FAIR', 'POOR'])(
    'rejects retired return condition %s',
    (condition) => {
      expect(
        ReturnEquipmentRentalDto.schema.safeParse({
          assetConditions: [{ equipmentAssetId: assetId, condition }],
          idempotencyKey: key,
        }).success,
      ).toBe(false);
    },
  );

  it('rejects a return before the rental issue time', async () => {
    jest.setSystemTime(new Date('2026-09-13T07:59:00Z'));
    await expect(
      service.returnRental(actor, id, returning(), {}),
    ).rejects.toThrow('before it was issued');
    expect(db.equipmentRental.update).not.toHaveBeenCalled();
  });

  let row = fixture(),
    type = typeFixture(),
    assets = [{ id: assetId, condition: 'GOOD', status: 'AVAILABLE' }],
    owners = [{ rentalId: id, equipmentAssetId: assetId }],
    tail = Promise.resolve();
  const db = {
    equipmentRental: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    equipmentRentalCharge: { findUnique: jest.fn(), create: jest.fn() },
    equipmentRentalPayment: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    equipmentRentalAssetOccupancy: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    equipmentType: { findUnique: jest.fn(), update: jest.fn() },
    equipmentAsset: { update: jest.fn(), count: jest.fn() },
    reservation: { findUnique: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const settings = { get: jest.fn() },
    audit = { record: jest.fn() },
    rentals = { findOne: jest.fn() },
    accounts = {
      resolveForPayment: jest.fn().mockResolvedValue({
        receivingAccountId: null,
        receivingAccountSnapshot: null,
      }),
    };
  const service = new EquipmentRentalOperationsService(
    db as unknown as PrismaService,
    audit as unknown as AuditService,
    settings as unknown as SettingsService,
    rentals as unknown as EquipmentRentalsService,
    accounts as never,
  );
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-09-13T08:01:00Z') });
    jest.resetAllMocks();
    accounts.resolveForPayment.mockResolvedValue({
      receivingAccountId: null,
      receivingAccountSnapshot: null,
    });
    row = fixture();
    type = typeFixture();
    assets = [{ id: assetId, condition: 'GOOD', status: 'AVAILABLE' }];
    owners = [{ rentalId: id, equipmentAssetId: assetId }];
    tail = Promise.resolve();
    db.equipmentRental.findUnique.mockImplementation(
      ({ where }: { where: { id?: string; returnIdempotencyKey?: string } }) =>
        Promise.resolve(
          where.id
            ? row
            : row.returnIdempotencyKey === where.returnIdempotencyKey
              ? row
              : null,
        ),
    );
    db.equipmentRental.findMany.mockImplementation(() =>
      Promise.resolve([row]),
    );
    db.equipmentRental.update.mockImplementation(
      ({ data }: { data: Prisma.EquipmentRentalUncheckedUpdateInput }) => {
        row = { ...row, ...data } as Rental;
        return Promise.resolve(row);
      },
    );
    db.equipmentRentalCharge.findUnique.mockImplementation(
      ({ where }: { where: { idempotencyKey: string } }) =>
        Promise.resolve(
          row.charges.find(
            (charge) => charge.idempotencyKey === where.idempotencyKey,
          ) ?? null,
        ),
    );
    db.equipmentRentalCharge.create.mockImplementation(
      ({
        data,
      }: {
        data: Prisma.EquipmentRentalChargeUncheckedCreateInput;
      }) => {
        const charge = {
          ...data,
          id: key,
          amount: new Prisma.Decimal(data.amount as string),
          rateSnapshot: data.rateSnapshot ?? null,
          reason: data.reason ?? null,
          createdAt: new Date(),
        } as Rental['charges'][number];
        row = { ...row, charges: [...row.charges, charge] };
        return Promise.resolve(charge);
      },
    );
    db.equipmentRentalPayment.findUnique.mockImplementation(
      ({
        where,
      }: {
        where: { idempotencyKey?: string; voidIdempotencyKey?: string };
      }) =>
        Promise.resolve(
          row.payments.find((payment) =>
            where.idempotencyKey
              ? payment.idempotencyKey === where.idempotencyKey
              : payment.voidIdempotencyKey === where.voidIdempotencyKey,
          ) ?? null,
        ),
    );
    db.equipmentRentalPayment.create.mockImplementation(
      ({
        data,
      }: {
        data: Prisma.EquipmentRentalPaymentUncheckedCreateInput;
      }) => {
        const payment = {
          ...data,
          id: key,
          amount: new Prisma.Decimal(data.amount as string),
          externalReference: data.externalReference ?? null,
          createdAt: new Date(),
          voidedAt: null,
          voidReason: null,
          voidedByUserId: null,
          voidIdempotencyKey: null,
          voidIdempotencyFingerprint: null,
        } as Rental['payments'][number];
        row = { ...row, payments: [...row.payments, payment] };
        return Promise.resolve(payment);
      },
    );
    db.equipmentRentalPayment.update.mockImplementation(
      ({
        where,
        data,
      }: {
        where: { id: string };
        data: Prisma.EquipmentRentalPaymentUncheckedUpdateInput;
      }) => {
        row = {
          ...row,
          payments: row.payments.map((payment) =>
            payment.id === where.id
              ? ({ ...payment, ...data } as Rental['payments'][number])
              : payment,
          ),
        };
        return Promise.resolve(
          row.payments.find((payment) => payment.id === where.id),
        );
      },
    );
    db.equipmentRentalAssetOccupancy.findMany.mockImplementation(
      ({ where }: { where: { rentalId: string } }) =>
        Promise.resolve(
          owners.filter((owner) => owner.rentalId === where.rentalId),
        ),
    );
    db.equipmentRentalAssetOccupancy.deleteMany.mockImplementation(
      ({ where }: { where: { rentalId: string } }) => {
        owners = owners.filter((owner) => owner.rentalId !== where.rentalId);
        return Promise.resolve({ count: 1 });
      },
    );
    db.equipmentType.findUnique.mockImplementation(() => Promise.resolve(type));
    db.equipmentType.update.mockImplementation(({ data }: { data: object }) => {
      type = { ...type, ...data };
      return Promise.resolve(type);
    });
    db.equipmentAsset.update.mockImplementation(
      ({
        where,
        data,
      }: {
        where: { id: string };
        data: { condition: string; status: string };
      }) => {
        assets = assets.map((asset) =>
          asset.id === where.id ? { ...asset, ...data } : asset,
        );
        return Promise.resolve(assets[0]);
      },
    );
    db.equipmentAsset.count.mockImplementation(() =>
      Promise.resolve(
        assets.filter(
          (asset) =>
            asset.status === 'AVAILABLE' && asset.condition !== 'DAMAGED',
        ).length,
      ),
    );
    db.reservation.findUnique.mockResolvedValue({ status: 'CHECKED_IN' });
    settings.get.mockResolvedValue({
      rentalOpeningTime: '06:00',
      rentalCutoffTime: '17:00',
    });
    rentals.findOne.mockImplementation(() =>
      Promise.resolve({
        status: row.status,
        dueAt: row.dueAt.toISOString(),
        returnedQuantity: row.returnedQuantity,
        paymentSummary: rentalPaymentSummary(row),
      }),
    );
    // A rollback/serialization model, not an actual database concurrency test.
    db.$transaction.mockImplementation(
      (operation: (tx: typeof db) => Promise<unknown>) => {
        const work = tail.then(async () => {
          const oldRow = row,
            oldType = { ...type },
            oldAssets = [...assets],
            oldOwners = [...owners];
          try {
            return await operation(db);
          } catch (error) {
            row = oldRow;
            type = oldType;
            assets = oldAssets;
            owners = oldOwners;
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
  it('records a full return after closing and preserves unrelated occupancy/history', async () => {
    jest.setSystemTime(new Date('2026-09-13T10:00:00Z'));
    owners.push({ rentalId: otherKey, equipmentAssetId: otherKey });
    await service.returnRental(actor, id, returning(), {});
    expect(row.status).toBe('RETURNED');
    expect(row.returnedAt?.toISOString()).toBe('2026-09-13T10:00:00.000Z');
    expect(row.assets).toHaveLength(1);
    expect(owners).toEqual([
      { rentalId: otherKey, equipmentAssetId: otherKey },
    ]);
    expect(
      (await outstandingRentalBlockers(db, row.reservationId)).unreturned,
    ).toBe(false);
  });
  it('records damage, marks the last usable asset/type unavailable, and does not assess automatic fees', async () => {
    await service.returnRental(actor, id, returning('DAMAGED'), {});
    expect(assets[0]).toMatchObject({
      condition: 'DAMAGED',
      status: 'MAINTENANCE',
    });
    expect(type.status).toBe('INACTIVE');
    expect(row.charges).toHaveLength(1);
  });
  it('increases damaged quantity once and preserves total physical stock on retries', async () => {
    row = { ...row, trackingMode: 'QUANTITY', quantity: 2, assets: [] };
    type.totalQuantity = 2;
    const dto = ReturnEquipmentRentalDto.schema.parse({
      damagedQuantity: 2,
      idempotencyKey: key,
    });
    await service.returnRental(actor, id, dto, {});
    const timestamp = row.returnedAt;
    await service.returnRental(actor, id, dto, {});
    expect(type).toMatchObject({
      totalQuantity: 2,
      unavailableQuantity: 2,
      status: 'INACTIVE',
    });
    expect(row.returnedAt).toEqual(timestamp);
    expect(audit.record).toHaveBeenCalledTimes(1);
    await expect(
      service.returnRental(actor, id, { ...dto, damagedQuantity: 1 }, {}),
    ).rejects.toThrow('Idempotency');
  });
  it('rejects incomplete/foreign asset assessments and ownership conflicts before releasing items', async () => {
    await expect(
      service.returnRental(
        actor,
        id,
        { ...returning(), assetConditions: [] },
        {},
      ),
    ).rejects.toThrow('Full return');
    await expect(
      service.returnRental(
        actor,
        id,
        {
          ...returning(),
          assetConditions: [{ equipmentAssetId: otherKey, condition: 'GOOD' }],
        },
        {},
      ),
    ).rejects.toThrow('Full return');
    owners = [{ rentalId: otherKey, equipmentAssetId: assetId }];
    await expect(
      service.returnRental(actor, id, returning(), {}),
    ).rejects.toThrow('ownership');
    expect(db.equipmentRentalAssetOccupancy.deleteMany).not.toHaveBeenCalled();
  });
  it('keeps returned equipment debt blocking until exact full charge payment', async () => {
    await service.returnRental(actor, id, returning(), {});
    const charge = AddEquipmentRentalChargeDto.schema.parse({
      amount: '20.00',
      reason: 'Late return',
      idempotencyKey: key,
    });
    await service.addCharge(actor, id, charge, {});
    await service.addCharge(actor, id, charge, {});
    expect(row.charges).toHaveLength(2);
    expect(await outstandingRentalBlockers(db, row.reservationId)).toEqual({
      unreturned: false,
      unpaid: true,
    });
    const payment = RecordEquipmentRentalPaymentDto.schema.parse({
      amount: '20.00',
      method: 'CASH',
      idempotencyKey: key,
    });
    await expect(
      service.recordPayment(actor, id, { ...payment, amount: '10.00' }, {}),
    ).rejects.toThrow('Exact outstanding');
    await expect(
      service.recordPayment(actor, id, { ...payment, amount: '21.00' }, {}),
    ).rejects.toThrow('Exact outstanding');
    jest.setSystemTime(new Date('2026-09-13T10:00:00Z'));
    await service.recordPayment(actor, id, payment, {});
    await service.recordPayment(actor, id, payment, {});
    expect(row.payments).toHaveLength(2);
    expect(await outstandingRentalBlockers(db, row.reservationId)).toEqual({
      unreturned: false,
      unpaid: false,
    });
  });
  it('mirrors rental payments into the centralized ledger and voids both records', async () => {
    const ledger = {
      create: jest.fn().mockResolvedValue({ id: 'ledger-payment-id' }),
      update: jest.fn().mockResolvedValue({}),
    };
    (db as typeof db & { payment: typeof ledger }).payment = ledger;

    try {
      await service.returnRental(actor, id, returning(), {});
      await service.addCharge(
        actor,
        id,
        AddEquipmentRentalChargeDto.schema.parse({
          amount: '20.00',
          reason: 'Late return',
          idempotencyKey: key,
        }),
        {},
      );
      const payment = RecordEquipmentRentalPaymentDto.schema.parse({
        amount: '20.00',
        method: 'E_WALLET',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: 'GCASH-RENTAL-123',
        idempotencyKey: key,
      });
      accounts.resolveForPayment.mockResolvedValueOnce({
        receivingAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        receivingAccountSnapshot: {
          institution: 'Example Wallet',
          method: 'E_WALLET',
          accountName: 'Example Resort',
          accountNumber: 'EXAMPLE-ONLY',
        },
      });

      await service.recordPayment(actor, id, payment, {});

      expect(ledger.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            reservationId: null,
            equipmentRentalId: id,
            amount: '20.00',
            purpose: 'EQUIPMENT_RENTAL',
            externalReference: 'GCASH-RENTAL-123',
            receivingAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
            receivingAccountSnapshot: expect.objectContaining({
              method: 'E_WALLET',
            }) as unknown,
          }) as unknown,
        }),
      );
      expect(row.payments.at(-1)?.ledgerPaymentId).toBe('ledger-payment-id');

      await service.voidPayment(
        actor,
        id,
        row.payments.at(-1)!.id,
        {
          reason: 'Duplicate rental payment',
          idempotencyKey: otherKey,
        },
        {},
      );
      expect(ledger.update).toHaveBeenCalledWith({
        where: { id: 'ledger-payment-id' },
        data: expect.objectContaining({
          voidReason: 'Duplicate rental payment',
        }) as unknown,
      });
    } finally {
      delete (db as typeof db & { payment?: typeof ledger }).payment;
    }
  });
  it('voids payment once, restores debt, preserves purchased time and rejects other rental payment IDs', async () => {
    const dto = VoidEquipmentRentalPaymentDto.schema.parse({
      reason: 'Incorrect cash entry',
      idempotencyKey: key,
    });
    await expect(
      service.voidPayment(actor, id, otherKey, dto, {}),
    ).rejects.toThrow('not found');
    const dueAt = row.dueAt;
    await service.voidPayment(actor, id, row.payments[0].id, dto, {});
    const when = row.payments[0].voidedAt;
    await service.voidPayment(actor, id, row.payments[0].id, dto, {});
    expect(row.payments[0].voidedAt).toEqual(when);
    expect(row.dueAt).toEqual(dueAt);
    expect(rentalPaymentSummary(row).balanceDue).toBe('50.00');
    await expect(
      service.voidPayment(
        actor,
        id,
        row.payments[0].id,
        { ...dto, reason: 'Different reason' },
        {},
      ),
    ).rejects.toThrow('Idempotency');
  });
  it('allows correction voids after checkout without reopening the stay', async () => {
    db.reservation.findUnique.mockResolvedValue({ status: 'CHECKED_OUT' });
    await service.voidPayment(
      actor,
      id,
      row.payments[0].id,
      { reason: 'Incorrect receipt', idempotencyKey: key },
      {},
    );
    expect(row.payments[0].voidedAt).not.toBeNull();
    expect(row.dueAt).toBeDefined();
  });
  it('rejects new financial changes after stay checkout while permitting retries of recorded operations', async () => {
    const dto = AddEquipmentRentalChargeDto.schema.parse({
      amount: '20.00',
      reason: 'Damage assessed',
      idempotencyKey: key,
    });
    await service.addCharge(actor, id, dto, {});
    db.reservation.findUnique.mockResolvedValue({ status: 'CHECKED_OUT' });
    await service.addCharge(actor, id, dto, {});
    await expect(
      service.addCharge(actor, id, { ...dto, idempotencyKey: otherKey }, {}),
    ).rejects.toThrow();
    await expect(
      service.recordPayment(
        actor,
        id,
        RecordEquipmentRentalPaymentDto.schema.parse({
          amount: '20.00',
          method: 'CASH',
          idempotencyKey: key,
        }),
        {},
      ),
    ).rejects.toThrow('checked-in');
  });
  it('prepayments extend from existing due time, save current rates and remain idempotent after closing', async () => {
    await service.extend(actor, id, extension(), {});
    expect(row.dueAt.toISOString()).toBe('2026-09-13T08:06:00.000Z');
    expect(row.charges).toHaveLength(2);
    expect(row.payments).toHaveLength(2);
    expect(rentalPaymentSummary(row).balanceDue).toBe('0.00');
    jest.setSystemTime(new Date('2026-09-13T10:00:00Z'));
    await service.extend(actor, id, extension(), {});
    expect(row.charges).toHaveLength(2);
    expect(audit.record).toHaveBeenCalledTimes(1);
  });
  it('rejects stale due times, stale rates, unpaid extensions and overdue rentals', async () => {
    await expect(
      service.extend(
        actor,
        id,
        { ...extension(), expectedDueAt: '2026-09-13T08:02:00.000Z' },
        {},
      ),
    ).rejects.toThrow('due time changed');
    type.rentalIntervalMinutes = 10;
    await expect(service.extend(actor, id, extension(), {})).rejects.toThrow(
      'rate changed',
    );
    type = typeFixture();
    await expect(
      service.extend(
        actor,
        id,
        { ...extension(), payment: { amount: '49.00', method: 'CASH' } },
        {},
      ),
    ).rejects.toThrow('full extension');
    jest.setSystemTime(new Date(RENTAL_EXAMPLE.dueAt));
    await expect(service.extend(actor, id, extension(), {})).rejects.toThrow(
      'window has ended',
    );
    expect(row.charges).toHaveLength(1);
  });
  it('applies the earlier saved/current closing clock and forbids cross-day/daily/per-use extensions', async () => {
    settings.get.mockResolvedValue({
      rentalOpeningTime: '06:00',
      rentalCutoffTime: '16:04',
    });
    await expect(service.extend(actor, id, extension(), {})).rejects.toThrow(
      'exceeds cutoff',
    );
    row.dueAt = new Date('2026-09-13T08:59:00Z');
    settings.get.mockResolvedValue({
      rentalOpeningTime: '06:00',
      rentalCutoffTime: '18:00',
    });
    await expect(
      service.extend(
        actor,
        id,
        { ...extension(), expectedDueAt: row.dueAt.toISOString() },
        {},
      ),
    ).rejects.toThrow('exceeds cutoff');
    row = fixture();
    row.charges[0].rateSnapshot = {
      ...RENTAL_EXAMPLE.charges[0].rateSnapshot,
      pricingMode: 'PER_DAY',
      intervalMinutes: null,
      dueAt: '2026-09-13T09:00:00.000Z',
    };
    await expect(service.extend(actor, id, extension(), {})).rejects.toThrow(
      'cannot be extended',
    );
  });
  it('rolls back damage/ownership/return metadata if audit fails', async () => {
    audit.record.mockRejectedValue(new Error('audit failed'));
    await expect(
      service.returnRental(actor, id, returning('DAMAGED'), {}),
    ).rejects.toThrow('audit failed');
    expect(row.status).toBe('ISSUED');
    expect(type.status).toBe('ACTIVE');
    expect(assets[0].condition).toBe('GOOD');
    expect(owners).toHaveLength(1);
  });
  it('simulates a return winning over a competing extension without new charges', async () => {
    const results = await Promise.allSettled([
      service.returnRental(actor, id, returning(), {}),
      service.extend(
        actor,
        id,
        {
          ...extension(),
          idempotencyKey: '206526f0-c03f-41f9-b279-2732f97d1666',
        },
        {},
      ),
    ]);
    expect(results.map((item) => item.status)).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(row.status).toBe('RETURNED');
    expect(row.charges).toHaveLength(1);
  });
});
