import { Prisma } from '../generated/prisma/client';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { BOOKING_PAYMENT_REQUEST_EXAMPLE } from './booking-payment-requests.examples';
import { CheckoutHoldsService } from './checkout-holds.service';

describe('CheckoutHoldsService start', () => {
  const snapshot = {
    version: 3,
    ...BOOKING_PAYMENT_REQUEST_EXAMPLE.booking,
    policy: {
      fullPaymentRequired: true,
      downpaymentPercentage: 50,
      dayTourDailyCapacity: 100,
    },
  };
  const dto = {
    packageId: snapshot.package.id,
    startDate: snapshot.stay.startDate,
    guestCount: 2,
    firstName: 'Maria',
    lastName: 'Santos',
    email: 'maria@example.com',
    phone: '+639171234567',
    selectedExtras: [],
    idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
  };
  const actor = {
    sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
    type: 'access' as const,
    role: 'ADMIN' as const,
    permissions: ['reservations:create', 'payments:create'],
    mustChangePassword: false,
  };
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        `STAFF:${actor.sub}`,
        dto.packageId,
        dto.startDate,
        null,
        dto.guestCount,
        dto.firstName,
        dto.lastName,
        dto.email,
        dto.phone,
        null,
        dto.selectedExtras,
        null,
        'FULL',
      ]),
    )
    .digest('hex');
  const record = {
    id: '38251fbe-f55f-41d0-b793-423aef3c704d',
    reference: 'STAFF-HOLD-A1B2C3D4E5F60708',
    status: 'ACTIVE',
    bookingSnapshot: snapshot,
    totalAmount: new Prisma.Decimal('1200.00'),
    paymentOption: 'FULL',
    downpaymentPercentage: 50,
    requiredInitialAmount: new Prisma.Decimal('1200.00'),
    expiresAt: new Date(Date.now() + 600_000),
    idempotencyFingerprint: fingerprint,
  };

  function setup() {
    const transaction = {
      $queryRaw: jest.fn(),
      reservationUnitAssignment: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn(),
      },
      checkoutHold: {
        findUnique: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest.fn(),
        update: jest.fn(),
        create: jest
          .fn()
          .mockImplementation((input: { data: { reference: string } }) =>
            Promise.resolve({ ...record, reference: input.data.reference }),
          ),
      },
    };
    const prisma = {
      checkoutHold: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((operation: (tx: typeof transaction) => unknown) =>
        Promise.resolve(operation(transaction)),
      ),
    };
    const reservations = {
      expireStaleCheckoutHolds: jest.fn(),
      preparePaymentRequest: jest.fn(),
      selectUnitsForSnapshot: jest.fn().mockResolvedValue([]),
      reserveVoucherForHold: jest.fn(),
      releaseVoucherForCheckoutHold: jest.fn(),
    };
    reservations.preparePaymentRequest.mockImplementation(
      async (tx: unknown) => {
        await reservations.expireStaleCheckoutHolds(tx);
        return { snapshot, available: true, checkoutHoldMinutes: 10 };
      },
    );
    const audit = { record: jest.fn() };
    const service = new CheckoutHoldsService(
      prisma as never,
      reservations as never,
      audit as never,
    );
    return { service, prisma, transaction, reservations, audit };
  }

  it('uses one transaction and one expiry pass for a new staff hold', async () => {
    const { service, prisma, transaction, reservations } = setup();

    const result = await service.startStaff(actor, dto, {});

    expect(result.reference).toMatch(/^STAFF-HOLD-[A-F0-9]{16}$/);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(reservations.expireStaleCheckoutHolds).toHaveBeenCalledTimes(1);
    expect(reservations.preparePaymentRequest).toHaveBeenCalledTimes(1);
    expect(reservations.preparePaymentRequest).toHaveBeenCalledWith(
      transaction,
      dto,
      undefined,
      { deferAccommodationAvailability: true, voucherAudience: 'STAFF' },
    );
    expect(reservations.reserveVoucherForHold).toHaveBeenCalledWith(
      transaction,
      snapshot,
      record.id,
      'STAFF',
    );
    expect(transaction.checkoutHold.create).toHaveBeenCalledTimes(1);
  });

  it('rejects a hold when concrete accommodation selection fails', async () => {
    const { service, transaction, reservations } = setup();
    reservations.selectUnitsForSnapshot.mockResolvedValue(null);

    await expect(service.startStaff(actor, dto, {})).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(transaction.checkoutHold.create).not.toHaveBeenCalled();
  });

  it('refreshes an expired idempotent hold before returning it', async () => {
    const { service, prisma, transaction, reservations } = setup();
    const expired = { ...record, status: 'EXPIRED', expiresAt: new Date(0) };
    prisma.checkoutHold.findUnique.mockResolvedValue({
      ...record,
      expiresAt: new Date(0),
    });
    transaction.checkoutHold.findUniqueOrThrow.mockResolvedValue(expired);

    const result = await service.startStaff(actor, dto, {});
    expect(result.status).toBe('EXPIRED');
    expect(reservations.expireStaleCheckoutHolds).toHaveBeenCalledTimes(1);
    expect(transaction.checkoutHold.create).not.toHaveBeenCalled();
  });
  describe('customer cancellation', () => {
    const publicRecord = { ...record, reference: 'HOLD-A1B2C3D4E5F60708' };

    it('authenticates with the original key and releases held units transactionally', async () => {
      const { service, transaction, audit, reservations } = setup();
      transaction.checkoutHold.findUnique.mockResolvedValue(publicRecord);
      transaction.checkoutHold.findUniqueOrThrow.mockResolvedValue(
        publicRecord,
      );
      transaction.reservationUnitAssignment.findMany.mockResolvedValue([
        { accommodationUnitId: 'unit-1' },
      ]);
      transaction.checkoutHold.update.mockImplementation(
        ({ data }: { data: object }) =>
          Promise.resolve({ ...publicRecord, ...data }),
      );
      const result = await service.cancel(
        publicRecord.reference,
        {
          idempotencyKey: dto.idempotencyKey,
        },
        {},
      );
      expect(result.status).toBe('EXPIRED');
      expect(result.inventoryHeld).toBe(false);
      expect(Date.parse(result.expiresAt)).toBeLessThanOrEqual(Date.now());
      expect(transaction.checkoutHold.findUnique).toHaveBeenCalledWith({
        where: {
          reference: publicRecord.reference,
          idempotencyKey: dto.idempotencyKey,
        },
        select: { id: true },
      });
      expect(
        transaction.reservationUnitAssignment.updateMany,
      ).toHaveBeenCalledWith({
        where: { checkoutHoldId: record.id, blocksAvailability: true },
        data: { blocksAvailability: false },
      });
      expect(reservations.releaseVoucherForCheckoutHold).toHaveBeenCalledWith(
        transaction,
        record.id,
        'Checkout hold cancelled',
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'checkout_hold.cancelled',
        }),
        transaction,
      );
      expect(transaction.$queryRaw).toHaveBeenCalledTimes(2);
      expect(transaction.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        transaction.checkoutHold.findUniqueOrThrow.mock.invocationCallOrder[0],
      );
    });

    it('returns the already expired hold on repeated cancellation without writes', async () => {
      const { service, transaction, audit } = setup();
      transaction.checkoutHold.findUnique.mockResolvedValue(publicRecord);
      transaction.checkoutHold.findUniqueOrThrow.mockResolvedValue({
        ...publicRecord,
        status: 'EXPIRED',
        expiresAt: new Date(0),
      });
      const result = await service.cancel(publicRecord.reference, dto, {});
      expect(result.status).toBe('EXPIRED');
      expect(transaction.checkoutHold.update).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('does not expose or mutate a hold when its key is incorrect', async () => {
      const { service, transaction } = setup();
      await expect(
        service.cancel(publicRecord.reference, dto, {}),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(transaction.checkoutHold.update).not.toHaveBeenCalled();
      expect(transaction.$queryRaw).not.toHaveBeenCalled();
    });

    it('rejects a hold that converted while waiting for the lock', async () => {
      const { service, transaction } = setup();
      transaction.checkoutHold.findUnique.mockResolvedValue(publicRecord);
      transaction.checkoutHold.findUniqueOrThrow.mockResolvedValue({
        ...publicRecord,
        status: 'CONVERTED',
      });
      await expect(
        service.cancel(publicRecord.reference, dto, {}),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(
        transaction.reservationUnitAssignment.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('does not permit cancelling staff holds', async () => {
      const { service, prisma } = setup();
      await expect(
        service.cancel(record.reference, dto, {}),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});
