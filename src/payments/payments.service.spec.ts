import { BadRequestException, ConflictException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MediaService } from '../media/media.service';
import { ImageFileValidator } from '../media/image-file.validator';
import { PaymentsService } from './payments.service';

const reservationId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'FRONT_DESK',
  permissions: ['payments:create'],
  mustChangePassword: false,
};
const staff = {
  id: actor.sub,
  firstName: 'Andrea',
  lastName: 'Manager',
  email: 'manager@example.com',
};
const paymentRecord = (overrides: Record<string, unknown> = {}) => ({
  id: '9bd846a6-13e0-47d3-8fd8-f79bfa2215bc',
  reference: 'PAY-A1B2C3D4E5F60708',
  reservationId,
  amount: new Prisma.Decimal('2000.00'),
  method: 'E_WALLET',
  externalReference: 'GCASH-123456789',
  note: null,
  receivedAt: new Date('2026-01-02T01:30:00.000Z'),
  recordedBy: staff,
  voidedAt: null,
  voidReason: null,
  voidedBy: null,
  idempotencyFingerprint: null,
  refunds: [],
  createdAt: new Date('2026-01-02T01:31:00.000Z'),
  ...overrides,
});
const refundRecord = (overrides: Record<string, unknown> = {}) => ({
  id: '4337e393-0511-430b-b4cf-e9a290e00471',
  paymentId: paymentRecord().id,
  reference: 'REF-B1C2D3E4F5A60718',
  amount: new Prisma.Decimal('500.00'),
  method: 'E_WALLET',
  externalReference: 'GCASH-REFUND-123456789',
  reason: 'Guest-count adjustment',
  refundedAt: new Date('2026-01-03T01:30:00.000Z'),
  recordedBy: staff,
  voidedAt: null,
  voidReason: null,
  voidedBy: null,
  idempotencyFingerprint: null,
  createdAt: new Date('2026-01-03T01:31:00.000Z'),
  ...overrides,
});
const reservationRecord = (overrides: Record<string, unknown> = {}) => ({
  id: reservationId,
  bookingReference: 'MUNI-A1B2C3D4E5F60708',
  totalAmount: new Prisma.Decimal('5600.00'),
  status: 'CONFIRMED',
  payments: [],
  ...overrides,
});

describe('PaymentsService', () => {
  const database = {
    bookingSettlement: { findUnique: jest.fn() },
    bookingChange: { findUnique: jest.fn() },
    reservation: { findUnique: jest.fn() },
    payment: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      aggregate: jest.fn(),
    },
    reservationAdditionalCharge: { findFirst: jest.fn() },
    paymentRefund: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    paymentEvidence: { findUnique: jest.fn() },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const accounts = {
    resolveForPayment: jest.fn().mockResolvedValue({
      receivingAccountId: null,
      receivingAccountSnapshot: null,
    }),
  };
  const service = new PaymentsService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
    accounts as never,
  );
  const bookingChanges = {
    finalizePaymentGatedAmendment: jest.fn(),
    findOne: jest.fn(),
  };
  const bookingPaymentService = new PaymentsService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
    accounts as never,
    undefined,
    undefined,
    undefined,
    undefined,
    bookingChanges as never,
  );
  const media = {
    uploadAuthenticatedImage: jest.fn(),
    deleteAuthenticatedImage: jest.fn(),
    createAuthenticatedImageUrl: jest.fn(),
  };
  const validator = { validate: jest.fn() };
  const evidenceService = new PaymentsService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
    accounts as never,
    undefined,
    media as unknown as MediaService,
    validator as unknown as ImageFileValidator,
  );
  const dto = {
    amount: '2000.00',
    method: 'E_WALLET' as const,
    externalReference: 'GCASH-123456789',
    paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
    note: null,
    receivedAt: '2026-01-02T01:30:00.000Z',
    idempotencyKey: '260dd52d-3c2c-46de-86f7-44b40ccaf94d',
  };
  const bookingChangePaymentDto = {
    amount: '300.00',
    method: 'CASH' as const,
    note: 'Received at front desk',
    receivedAt: '2026-01-02T01:30:00.000Z',
    idempotencyKey: '360dd52d-3c2c-46de-86f7-44b40ccaf94d',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
  });

  it('derives history balances from active payments and refunds', async () => {
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({
        payments: [
          paymentRecord({
            refunds: [
              {
                id: '4337e393-0511-430b-b4cf-e9a290e00471',
                reference: 'REF-A1B2C3D4E5F60708',
                amount: new Prisma.Decimal('500.00'),
                method: 'E_WALLET',
                externalReference: null,
                reason: 'Adjustment',
                refundedAt: new Date('2026-01-03T01:30:00.000Z'),
                recordedBy: staff,
                voidedAt: null,
                voidReason: null,
                voidedBy: null,
                createdAt: new Date('2026-01-03T01:31:00.000Z'),
              },
            ],
          }),
        ],
      }),
    );

    const result = await service.findHistory(reservationId);

    expect(result.paymentSummary).toEqual({
      paidAmount: '2000.00',
      refundedAmount: '500.00',
      netPaidAmount: '1500.00',
      balanceDue: '4100.00',
      state: 'PARTIALLY_PAID',
    });
  });

  it('records a locked payment and audits only safe financial fields', async () => {
    database.payment.findUnique.mockResolvedValue(null);
    database.reservation.findUnique.mockResolvedValue(reservationRecord());
    database.payment.create.mockResolvedValue(paymentRecord());
    accounts.resolveForPayment.mockResolvedValueOnce({
      receivingAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
      receivingAccountSnapshot: {
        institution: 'Example Wallet',
        method: 'E_WALLET',
        accountName: 'Example Resort',
        accountNumber: 'EXAMPLE-ONLY',
      },
    });

    const result = await service.record(actor, reservationId, dto, {
      ipAddress: '127.0.0.1',
    });

    expect(database.$queryRaw).toHaveBeenCalledTimes(1);
    expect(result.paymentSummary).toEqual(
      expect.objectContaining({
        paidAmount: '2000.00',
        balanceDue: '3600.00',
        state: 'PARTIALLY_PAID',
      }),
    );
    const createCalls = database.payment.create.mock.calls as unknown as Array<
      [{ data: { idempotencyFingerprint?: string } }]
    >;
    const createInput = createCalls[0][0];
    expect(createInput.data.idempotencyFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(createInput.data).toMatchObject({
      receivingAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
      receivingAccountSnapshot: expect.objectContaining({
        method: 'E_WALLET',
      }) as unknown,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment.recorded',
        details: {
          reservationId,
          reference: 'PAY-A1B2C3D4E5F60708',
          amount: '2000.00',
          method: 'E_WALLET',
        },
      }),
      database,
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('GCASH-123');
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(
      dto.idempotencyKey,
    );
  });

  it('records and finalizes an accepted booking-change payment atomically', async () => {
    const changeId = 'a1fca7a8-c7ed-46cf-bd4c-0e0b45f0c1e5';
    database.bookingChange.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({
        id: changeId,
        status: 'AWAITING_PAYMENT',
        paymentRequiredAmount: new Prisma.Decimal('300.00'),
        paymentFullAmount: new Prisma.Decimal('5600.00'),
        paymentDueAt: new Date(Date.now() + 60_000),
      });
    database.payment.findUnique.mockResolvedValue(null);
    database.reservation.findUnique.mockResolvedValue(reservationRecord());
    database.payment.create.mockResolvedValue(paymentRecord());
    bookingChanges.findOne.mockResolvedValue({
      id: changeId,
      status: 'APPROVED',
    });

    const result = await bookingPaymentService.recordBookingChangePayment(
      actor,
      changeId,
      bookingChangePaymentDto,
      {},
    );

    expect(result).toEqual({ id: changeId, status: 'APPROVED' });
    expect(database.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          reservationId,
          amount: new Prisma.Decimal('300.00'),
          purpose: 'RESERVATION_BALANCE',
          method: 'CASH',
          note: 'Received at front desk',
        }) as unknown,
      }),
    );
    expect(bookingChanges.finalizePaymentGatedAmendment).toHaveBeenCalledWith(
      database,
      changeId,
      actor.sub,
      paymentRecord().id,
      new Prisma.Decimal('300.00'),
    );
  });

  it('records an arrival addition against its exact charge and purpose', async () => {
    const additionalChargeId = '0cbf350d-edcf-49d0-b596-6e42a45be829';
    database.payment.findUnique.mockResolvedValue(null);
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({
        totalAmount: new Prisma.Decimal('5600.00'),
        additionalCharges: [{ subtotal: new Prisma.Decimal('200.00') }],
      }),
    );
    database.reservationAdditionalCharge.findFirst.mockResolvedValue({
      subtotal: new Prisma.Decimal('200.00'),
    });
    database.payment.aggregate.mockResolvedValue({ _sum: { amount: null } });
    database.payment.create.mockResolvedValue(
      paymentRecord({
        amount: new Prisma.Decimal('200.00'),
        purpose: 'RESERVATION_ADDITIONAL',
        additionalChargeId,
      }),
    );

    await service.record(
      actor,
      reservationId,
      {
        ...dto,
        amount: '200.00',
        purpose: 'RESERVATION_ADDITIONAL',
        additionalChargeId,
        idempotencyKey: 'c3ab3bd0-b136-45d3-a97c-d25c32cc7469',
      },
      {},
    );

    expect(database.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: new Prisma.Decimal('200.00'),
          purpose: 'RESERVATION_ADDITIONAL',
          additionalChargeId,
        }) as unknown,
      }),
    );
    await expect(
      service.record(
        actor,
        reservationId,
        {
          ...dto,
          amount: '199.00',
          purpose: 'RESERVATION_ADDITIONAL',
          additionalChargeId,
          idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
        },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns the original payment for an identical idempotent retry', async () => {
    database.payment.findUnique.mockResolvedValueOnce(null);
    database.reservation.findUnique.mockResolvedValueOnce(reservationRecord());
    database.payment.create.mockImplementation((input: { data: object }) =>
      Promise.resolve(
        paymentRecord({
          idempotencyFingerprint: (
            input.data as { idempotencyFingerprint: string }
          ).idempotencyFingerprint,
        }),
      ),
    );
    await service.record(actor, reservationId, dto, {});
    const retryCreateCalls = database.payment.create.mock
      .calls as unknown as Array<
      [{ data: { idempotencyFingerprint: string } }]
    >;
    const fingerprint = retryCreateCalls[0][0].data.idempotencyFingerprint;

    jest.clearAllMocks();
    const existing = paymentRecord({ idempotencyFingerprint: fingerprint });
    database.payment.findUnique.mockResolvedValue(existing);
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ payments: [existing] }),
    );
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );

    const result = await service.record(actor, reservationId, dto, {});
    expect(result.payment.id).toBe(existing.id);
    expect(database.payment.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects overpayment and inactive reservations', async () => {
    database.payment.findUnique.mockResolvedValue(null);
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ totalAmount: new Prisma.Decimal('1000.00') }),
    );
    await expect(
      service.record(actor, reservationId, dto, {}),
    ).rejects.toBeInstanceOf(ConflictException);

    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ status: 'CANCELLED' }),
    );
    await expect(
      service.record(actor, reservationId, dto, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects reuse of an idempotency key with different input', async () => {
    database.payment.findUnique.mockResolvedValue(
      paymentRecord({ idempotencyFingerprint: 'different' }),
    );

    await expect(
      service.record(actor, reservationId, dto, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(database.payment.create).not.toHaveBeenCalled();
  });

  it('voids a payment without active refunds and restores the balance', async () => {
    const payment = paymentRecord();
    const voided = paymentRecord({
      voidedAt: new Date('2026-01-04T01:30:00.000Z'),
      voidReason: 'Duplicate entry',
      voidedBy: staff,
    });
    database.payment.findUnique.mockResolvedValue({ reservationId });
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ payments: [payment] }),
    );
    database.payment.update.mockResolvedValue(voided);

    const result = await service.voidPayment(
      actor,
      payment.id,
      { reason: 'Duplicate entry' },
      {},
    );

    expect(result.paymentSummary).toEqual({
      paidAmount: '0.00',
      refundedAmount: '0.00',
      netPaidAmount: '0.00',
      balanceDue: '5600.00',
      state: 'UNPAID',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment.voided',
        details: {
          reservationId,
          reference: payment.reference,
          amount: '2000.00',
          reasonProvided: true,
        },
      }),
      database,
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(
      'Duplicate entry',
    );
  });

  it('does not void a payment with an active refund', async () => {
    const payment = paymentRecord({ refunds: [refundRecord()] });
    database.payment.findUnique.mockResolvedValue({ reservationId });
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ payments: [payment] }),
    );

    await expect(
      service.voidPayment(actor, payment.id, { reason: 'Mistake' }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(database.payment.update).not.toHaveBeenCalled();
  });

  it('records a partial refund and increases the balance', async () => {
    const payment = paymentRecord();
    const refund = refundRecord();
    database.payment.findUnique.mockResolvedValue({ reservationId });
    database.paymentRefund.findUnique.mockResolvedValue(null);
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ payments: [payment] }),
    );
    database.paymentRefund.create.mockResolvedValue(refund);
    accounts.resolveForPayment.mockResolvedValueOnce({
      receivingAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
      receivingAccountSnapshot: {
        institution: 'Example Wallet',
        method: 'E_WALLET',
        accountName: 'Example Resort',
        accountNumber: 'EXAMPLE-ONLY',
      },
    });

    const result = await service.recordRefund(
      actor,
      payment.id,
      {
        amount: '500.00',
        method: 'E_WALLET',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: 'GCASH-REFUND-123456789',
        reason: 'Guest-count adjustment',
        refundedAt: '2026-01-03T01:30:00.000Z',
        idempotencyKey: 'c3ab3bd0-b136-45d3-a97c-d25c32cc7469',
      },
      {},
    );

    expect(result.paymentSummary).toEqual(
      expect.objectContaining({
        refundedAmount: '500.00',
        netPaidAmount: '1500.00',
        balanceDue: '4100.00',
      }),
    );
    expect(database.paymentRefund.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          payoutAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
          payoutAccountSnapshot: expect.objectContaining({
            method: 'E_WALLET',
          }) as unknown,
        }) as unknown,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment.refund_recorded',
        details: {
          paymentId: payment.id,
          reference: refund.reference,
          amount: '500.00',
          method: 'E_WALLET',
          reasonProvided: true,
        },
      }),
      database,
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(
      'Guest-count adjustment',
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(
      'GCASH-REFUND',
    );
  });

  it('prevents refunds above the payment refundable amount', async () => {
    const payment = paymentRecord({ refunds: [refundRecord()] });
    database.payment.findUnique.mockResolvedValue({ reservationId });
    database.paymentRefund.findUnique.mockResolvedValue(null);
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ payments: [payment] }),
    );

    await expect(
      service.recordRefund(
        actor,
        payment.id,
        {
          amount: '1600.00',
          method: 'CASH',
          reason: 'Cancellation',
          refundedAt: '2026-01-03T01:30:00.000Z',
        },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('voids a refund and restores its amount to net paid', async () => {
    const refund = refundRecord();
    const payment = paymentRecord({ refunds: [refund] });
    const voidedRefund = refundRecord({
      voidedAt: new Date('2026-01-04T01:30:00.000Z'),
      voidReason: 'Wrong refund entry',
      voidedBy: staff,
    });
    database.paymentRefund.findUnique.mockResolvedValue({
      paymentId: payment.id,
      payment: { reservationId },
    });
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ payments: [payment] }),
    );
    database.paymentRefund.update.mockResolvedValue(voidedRefund);

    const result = await service.voidRefund(
      actor,
      refund.id,
      { reason: 'Wrong refund entry' },
      {},
    );

    expect(result.paymentSummary).toEqual(
      expect.objectContaining({
        refundedAmount: '0.00',
        netPaidAmount: '2000.00',
        balanceDue: '3600.00',
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'payment.refund_voided' }),
      database,
    );
  });
  it('accepts on-site settlement during CHECKED_IN but keeps terminal bookings closed', async () => {
    database.payment.findUnique.mockResolvedValue(null);
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ status: 'CHECKED_IN' }),
    );
    database.payment.create.mockResolvedValue(paymentRecord());
    await expect(
      service.record(actor, reservationId, dto, {}),
    ).resolves.toHaveProperty('payment');
    expect(JSON.stringify(database.$queryRaw.mock.calls)).toContain(
      `reservation:${reservationId}`,
    );
    expect(JSON.stringify(database.$queryRaw.mock.calls)).not.toContain(
      'reservation-payments:',
    );
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ status: 'CHECKED_OUT' }),
    );
    await expect(
      service.record(
        actor,
        reservationId,
        { ...dto, idempotencyKey: undefined },
        {},
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('limits a linked manual payout to the remaining agreed obligation', async () => {
    const settlementId = '4337e393-0511-430b-b4cf-e9a290e00471';
    const payment = paymentRecord();
    database.payment.findUnique.mockResolvedValue({ reservationId });
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ payments: [payment] }),
    );
    database.bookingSettlement.findUnique.mockResolvedValue({
      id: settlementId,
      reservationId,
      agreedAmount: new Prisma.Decimal(200),
      refunds: [],
    });
    await expect(
      service.recordRefund(
        actor,
        payment.id,
        {
          amount: '201.00',
          method: 'CASH',
          reason: 'Agreed refund',
          refundedAt: '2026-01-03T01:30:00.000Z',
          settlementId,
        },
        {},
      ),
    ).rejects.toThrow('refundable');
    expect(database.paymentRefund.create).not.toHaveBeenCalled();
  });
  it('does not record a check-in-day refund before its scheduled day', async () => {
    const settlementId = '4337e393-0511-430b-b4cf-e9a290e00471';
    const payment = paymentRecord();
    database.payment.findUnique.mockResolvedValue({ reservationId });
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ payments: [payment] }),
    );
    database.bookingSettlement.findUnique.mockResolvedValue({
      id: settlementId,
      reservationId,
      agreedAmount: new Prisma.Decimal(200),
      refundTiming: 'CHECK_IN_DAY',
      refundDueAt: new Date('2026-01-04T00:00:00.000Z'),
      refunds: [],
    });
    await expect(
      service.recordRefund(
        actor,
        payment.id,
        {
          amount: '200.00',
          method: 'CASH',
          reason: 'Scheduled payout',
          refundedAt: '2026-01-03T01:30:00.000Z',
          settlementId,
        },
        {},
      ),
    ).rejects.toThrow('scheduled for the check-in day');
    expect(database.paymentRefund.create).not.toHaveBeenCalled();
  });
  it('requires settlement linkage even after a zero refund agreement', async () => {
    const payment = paymentRecord();
    database.payment.findUnique.mockResolvedValue({ reservationId });
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({
        payments: [payment],
        settlements: [{ agreedAmount: new Prisma.Decimal(0), refunds: [] }],
      }),
    );
    await expect(
      service.recordRefund(
        actor,
        payment.id,
        {
          amount: '1.00',
          method: 'CASH',
          reason: 'Manual payout',
          refundedAt: '2026-01-03T01:30:00.000Z',
        },
        {},
      ),
    ).rejects.toThrow('settlement');
  });
  it('cleans up uploaded refund evidence when recording rolls back', async () => {
    const payment = paymentRecord();
    database.payment.findUnique.mockResolvedValue({ reservationId });
    database.paymentRefund.findUnique.mockResolvedValue(null);
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ payments: [payment] }),
    );
    media.uploadAuthenticatedImage.mockResolvedValue({
      publicId: 'private/refund',
      providerAssetId: 'asset',
      format: 'png',
      mimeType: 'image/png',
      width: 10,
      height: 10,
      sizeBytes: 10,
    });
    database.paymentRefund.create.mockResolvedValue(
      refundRecord({ evidence: { id: 'evidence' } }),
    );
    audit.record.mockRejectedValueOnce(new Error('Audit unavailable'));
    const file = {
      buffer: Buffer.from('image'),
      mimetype: 'image/png',
      size: 5,
    } as Express.Multer.File;
    await expect(
      evidenceService.recordRefund(
        actor,
        payment.id,
        {
          amount: '500.00',
          method: 'CASH',
          reason: 'Manual payout',
          refundedAt: '2026-01-03T01:30:00.000Z',
          idempotencyKey: dto.idempotencyKey,
        },
        {},
        file,
      ),
    ).rejects.toThrow('Audit unavailable');
    expect(validator.validate).toHaveBeenCalledWith(file);
    expect(media.deleteAuthenticatedImage).toHaveBeenCalledWith(
      'private/refund',
    );
  });
  it('requires idempotency for optional refund evidence', async () => {
    database.payment.findUnique.mockResolvedValue({ reservationId });
    await expect(
      evidenceService.recordRefund(
        actor,
        paymentRecord().id,
        {
          amount: '1.00',
          method: 'CASH',
          reason: 'Manual payout',
          refundedAt: '2026-01-03T01:30:00.000Z',
        },
        {},
        { buffer: Buffer.from('image') } as Express.Multer.File,
      ),
    ).rejects.toThrow('idempotency');
    expect(media.uploadAuthenticatedImage).not.toHaveBeenCalled();
  });
  it('returns a short-lived private link for payment evidence', async () => {
    database.paymentEvidence.findUnique.mockResolvedValue({
      publicId: 'private/payment-proof',
      format: 'jpg',
    });
    media.createAuthenticatedImageUrl.mockReturnValue(
      'https://media.example/payment-proof',
    );

    await expect(
      evidenceService.paymentEvidence(paymentRecord().id),
    ).resolves.toEqual(
      expect.objectContaining({
        url: 'https://media.example/payment-proof',
      }),
    );
    expect(database.paymentEvidence.findUnique).toHaveBeenCalledWith({
      where: { paymentId: paymentRecord().id },
    });
  });
  it('rejects completed payouts recorded after checkout under the reservation lock', async () => {
    database.payment.findUnique.mockResolvedValue(paymentRecord());
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({ status: 'CHECKED_OUT', payments: [paymentRecord()] }),
    );
    await expect(
      service.recordRefund(
        actor,
        paymentRecord().id,
        {
          amount: '500.00',
          method: 'CASH',
          reason: 'Correction',
          refundedAt: '2026-01-03T01:30:00.000Z',
        },
        {},
      ),
    ).rejects.toThrow('after checkout');
    expect(database.paymentRefund.create).not.toHaveBeenCalled();
    expect(database.$queryRaw).toHaveBeenCalled();
  });
  it('requires linking manual refunds while an agreed obligation remains outstanding', async () => {
    const payment = paymentRecord();
    database.payment.findUnique.mockResolvedValue({ reservationId });
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({
        payments: [payment],
        settlements: [
          {
            id: 'settlement',
            agreedAmount: new Prisma.Decimal(200),
            refunds: [],
          },
        ],
      }),
    );
    await expect(
      service.recordRefund(
        actor,
        payment.id,
        {
          amount: '100.00',
          method: 'CASH',
          reason: 'Agreed refund',
          refundedAt: '2026-01-03T01:30:00.000Z',
        },
        {},
      ),
    ).rejects.toThrow('outstanding settlement');
  });
  it('requires a reference for online refunds even when called outside DTO validation', async () => {
    database.payment.findUnique.mockResolvedValue({ reservationId });
    await expect(
      service.recordRefund(
        actor,
        paymentRecord().id,
        {
          amount: '100.00',
          method: 'BANK_TRANSFER',
          reason: 'Refund',
          refundedAt: '2026-01-03T01:30:00.000Z',
        },
        {},
      ),
    ).rejects.toThrow('require a reference');
    expect(database.paymentRefund.create).not.toHaveBeenCalled();
  });
  it('blocks voiding money backing an outstanding refund promise', async () => {
    const payment = paymentRecord();
    database.payment.findUnique.mockResolvedValue({ reservationId });
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord({
        payments: [payment],
        settlements: [{ agreedAmount: new Prisma.Decimal(200), refunds: [] }],
      }),
    );
    await expect(
      service.voidPayment(actor, payment.id, { reason: 'Correction' }, {}),
    ).rejects.toThrow('refund is owed');
    expect(database.payment.update).not.toHaveBeenCalled();
  });
});
