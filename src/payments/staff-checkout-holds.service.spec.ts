import { ConflictException, GoneException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { StaffCheckoutHoldsService } from './staff-checkout-holds.service';
import type { AccessTokenPayload } from '../auth/auth.types';

describe('StaffCheckoutHoldsService', () => {
  const actor: AccessTokenPayload = {
    sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
    type: 'access',
    role: 'ADMIN',
    permissions: ['reservations:create', 'payments:create'],
    mustChangePassword: false,
  };
  const dto = {
    amount: '1200.00',
    method: 'E_WALLET' as const,
    paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
    externalReference: 'GCASH-123456789',
    idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
  };
  const file = {
    buffer: Buffer.from('proof'),
    mimetype: 'image/png',
  } as Express.Multer.File;
  const upload = {
    providerAssetId: 'asset-1',
    publicId: 'proof-1',
    format: 'png',
    mimeType: 'image/png',
    width: 10,
    height: 10,
    sizeBytes: 5,
  };
  const hold = {
    id: '7df3616b-17ce-453b-8754-405011f62f5e',
    reference: 'STAFF-HOLD-A1B2C3D4E5F60708',
    status: 'ACTIVE',
    packageId: '0cbf350d-edcf-49d0-b596-6e42a45be829',
    packageType: 'DAY_TOUR',
    startDate: new Date('2026-10-20T00:00:00.000Z'),
    endDate: new Date('2026-10-20T00:00:00.000Z'),
    guestCount: 2,
    contactEmail: 'maria@example.com',
    bookingSnapshot: {
      version: 3,
      schedule: { checkInTime: '08:00', checkOutTime: '17:00' },
      package: {
        id: '0cbf350d-edcf-49d0-b596-6e42a45be829',
        name: 'Day package',
        type: 'DAY_TOUR',
        pricingMode: 'FIXED',
        basePrice: '1200.00',
        entrancePricePerGuest: null,
        includedGuests: 2,
        inclusions: [],
        accommodationRequirements: [],
      },
      stay: {
        startDate: '2026-10-20',
        endDate: '2026-10-20',
        guestCount: 2,
        numberOfNights: 0,
      },
      contact: {
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
      },
      specialRequests: null,
      extras: [],
      pricing: {
        chargedEntranceGuestCount: 0,
        packageSubtotal: '1200.00',
        entranceSubtotal: '0.00',
        extrasSubtotal: '0.00',
        totalAmount: '1200.00',
      },
      policy: {
        fullPaymentRequired: true,
        dayTourDailyCapacity: 100,
      },
    },
    totalAmount: new Prisma.Decimal('1200.00'),
    paymentOption: 'FULL',
    downpaymentPercentage: 50,
    requiredInitialAmount: new Prisma.Decimal('1200.00'),
    expiresAt: new Date(Date.now() + 600_000),
  };

  function setup() {
    let createdPaymentId = 'payment-id';
    const transaction = {
      $queryRaw: jest.fn(),
      payment: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn((input: { data: { id: string } }) => {
          createdPaymentId = input.data.id;
          return Promise.resolve({ id: input.data.id });
        }),
      },
      checkoutHold: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce(hold)
          .mockResolvedValueOnce(hold),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      reservationUnitAssignment: { updateMany: jest.fn() },
    };
    const prisma = {
      payment: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const holds = { startStaff: jest.fn(), findStaff: jest.fn() };
    const reservations = {
      expireStaleCheckoutHolds: jest.fn(),
      createFromCheckoutHold: jest.fn().mockResolvedValue({
        id: 'reservation-id',
        bookingReference: 'MUNI-A1B2C3D4E5F60708',
      }),
      releaseVoucherForCheckoutHold: jest.fn(),
    };
    const management = {
      findOne: jest.fn().mockResolvedValue({ id: 'reservation-id' }),
    };
    const payments = {
      findHistory: jest.fn().mockImplementation(() => ({
        paymentSummary: {
          paidAmount: '1200.00',
          refundedAmount: '0.00',
          netPaidAmount: '1200.00',
          balanceDue: '0.00',
          state: 'PAID',
        },
        payments: [
          {
            id: createdPaymentId,
            reference: 'PAY-A1B2C3D4E5F60708',
          },
        ],
      })),
    };
    const accounts = {
      resolveForPayment: jest
        .fn()
        .mockImplementation(
          (_tx: unknown, method: string, accountId?: string) =>
            Promise.resolve(
              method === 'CASH'
                ? {
                    receivingAccountId: null,
                    receivingAccountSnapshot: null,
                  }
                : {
                    receivingAccountId: accountId,
                    receivingAccountSnapshot: {
                      institution: 'GCash',
                      method: 'E_WALLET',
                      accountName: 'MuniMuni Resort',
                      accountNumber: '09171234567',
                    },
                  },
            ),
        ),
    };
    const media = {
      uploadAuthenticatedImage: jest.fn().mockResolvedValue(upload),
      deleteAuthenticatedImage: jest.fn(),
    };
    const validator = { validate: jest.fn() };
    const audit = { record: jest.fn() };
    const notifications = { publish: jest.fn() };
    const logger = { error: jest.fn(), info: jest.fn() };
    const service = new StaffCheckoutHoldsService(
      prisma as never,
      holds as never,
      reservations as never,
      management as never,
      payments as never,
      accounts as never,
      media as never,
      validator as never,
      audit as never,
      notifications as never,
      logger as never,
    );
    return {
      service,
      transaction,
      prisma,
      reservations,
      accounts,
      media,
      audit,
      notifications,
    };
  }

  it('creates one confirmed reservation and payment directly from a staff hold', async () => {
    const {
      service,
      transaction,
      reservations,
      accounts,
      audit,
      notifications,
    } = setup();
    const result = await service.complete(actor, hold.reference, dto, file, {
      ipAddress: '127.0.0.1',
    });

    expect(reservations.createFromCheckoutHold).toHaveBeenCalledWith(
      transaction,
      hold.id,
      hold.bookingSnapshot,
      actor,
      { ipAddress: '127.0.0.1' },
    );
    expect(accounts.resolveForPayment).toHaveBeenCalledWith(
      transaction,
      dto.method,
      dto.paymentAccountId,
    );
    const paymentCall = transaction.payment.create.mock.calls[0] as unknown as [
      {
        data: {
          reservationId: string;
          amount: Prisma.Decimal;
          purpose: string;
          evidence: { create: typeof upload };
        };
      },
    ];
    expect(paymentCall[0].data).toMatchObject({
      reservationId: 'reservation-id',
      amount: new Prisma.Decimal('1200.00'),
      purpose: 'RESERVATION_INITIAL',
      evidence: { create: upload },
    });
    const holdUpdate = transaction.checkoutHold.update.mock
      .calls[0] as unknown as [{ data: { status: string } }];
    expect(holdUpdate[0].data.status).toBe('CONVERTED');
    expect(notifications.publish).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        action: 'RESERVATION_CREATED',
        targetId: 'reservation-id',
      }),
    );
    expect(notifications.publish.mock.invocationCallOrder[0]).toBeGreaterThan(
      transaction.payment.create.mock.invocationCallOrder[0],
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'checkout_hold.staff_completed',
        targetType: 'CHECKOUT_HOLD',
      }),
      transaction,
    );
    expect(result).toMatchObject({
      reservation: { id: 'reservation-id' },
      payment: { payment: { reference: 'PAY-A1B2C3D4E5F60708' } },
    });
  });

  it('completes a cash staff hold without proof or account data', async () => {
    const { service, transaction, media } = setup();
    await service.complete(
      actor,
      hold.reference,
      {
        ...dto,
        method: 'CASH',
        paymentAccountId: undefined,
        externalReference: undefined,
      },
      undefined,
      { ipAddress: '127.0.0.1' },
    );
    const paymentCall = transaction.payment.create.mock.calls[0] as unknown as [
      { data: Record<string, unknown> },
    ];
    expect(paymentCall[0].data).toMatchObject({
      method: 'CASH',
      externalReference: null,
    });
    expect(paymentCall[0].data.evidence).toBeUndefined();
    expect(media.uploadAuthenticatedImage).not.toHaveBeenCalled();
  });

  it('rejects a changed retry for an existing completion idempotency key', async () => {
    const { service, prisma, media } = setup();
    prisma.payment.findUnique.mockResolvedValue({
      id: 'payment-id',
      reservationId: 'reservation-id',
      idempotencyFingerprint: 'different',
    });

    await expect(
      service.complete(actor, hold.reference, dto, file, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(media.uploadAuthenticatedImage).not.toHaveBeenCalled();
  });

  it('does not queue another confirmation when a successful completion is retried', async () => {
    const { service, prisma, transaction, notifications } = setup();
    await service.complete(actor, hold.reference, dto, file, {});
    const [input] = transaction.payment.create.mock.calls[0] as unknown as [
      { data: { id: string; idempotencyFingerprint: string } },
    ];
    prisma.payment.findUnique.mockResolvedValue({
      id: input.data.id,
      reservationId: 'reservation-id',
      idempotencyFingerprint: input.data.idempotencyFingerprint,
    });
    const published = notifications.publish.mock.calls.length;
    await service.complete(actor, hold.reference, dto, file, {});
    expect(transaction.payment.create).toHaveBeenCalledTimes(1);
    expect(notifications.publish).toHaveBeenCalledTimes(published);
    expect(
      notifications.publish.mock.calls.filter(
        ([, event]) =>
          (event as { action: string }).action === 'RESERVATION_CREATED',
      ),
    ).toHaveLength(1);
  });

  it('expires the hold and releases its blocking rows before rejecting completion', async () => {
    const { service, transaction, media } = setup();
    transaction.checkoutHold.findUnique
      .mockReset()
      .mockResolvedValueOnce({ ...hold, status: 'EXPIRED' })
      .mockResolvedValueOnce({ ...hold, status: 'EXPIRED' });

    await expect(
      service.complete(actor, hold.reference, dto, file, {}),
    ).rejects.toBeInstanceOf(GoneException);
    expect(
      transaction.reservationUnitAssignment.updateMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { checkoutHoldId: hold.id, blocksAvailability: true },
      }),
    );
    expect(media.deleteAuthenticatedImage).toHaveBeenCalledWith(
      upload.publicId,
    );
  });
});
