import type { PaymentAccountsService } from '../settings/payment-accounts.service';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { MediaService } from '../media/media.service';
import { ReservationsService } from '../reservations/reservations.service';
import { ReservationExpirationService } from '../reservations/reservation-expiration.service';
import { BookingPaymentRequestsService } from './booking-payment-requests.service';
import {
  BookingPaymentRequestReviewService,
  ReviewRecord,
} from './booking-payment-request-review.service';
import { BOOKING_PAYMENT_REQUEST_EXAMPLE } from './booking-payment-requests.examples';
import { BOOKING_PAYMENT_APPROVED_EXAMPLE } from './booking-payment-request-review.examples';

const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: ['payments:review'],
  mustChangePassword: false,
};
const id = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const snapshot = {
  version: 1 as const,
  ...BOOKING_PAYMENT_REQUEST_EXAMPLE.booking,
  schedule: { checkInTime: '08:00', checkOutTime: '17:00' },
  policy: { fullPaymentRequired: true as const, dayTourDailyCapacity: 100 },
};
function pendingRequest(): ReviewRecord {
  return {
    id,
    reference: BOOKING_PAYMENT_REQUEST_EXAMPLE.reference,
    status: 'PENDING_REVIEW',
    conflict: null,
    packageId: snapshot.package.id,
    packageType: 'DAY_TOUR',
    guestCount: 2,
    contactEmail: snapshot.contact.email,
    startDate: new Date('2026-10-01T00:00:00.000Z'),
    endDate: new Date('2026-10-02T00:00:00.000Z'),
    bookingSnapshot: snapshot,
    totalAmount: new Prisma.Decimal('1200.00'),
    quotedTotalAmount: new Prisma.Decimal('1200.00'),
    paymentOption: 'FULL',
    downpaymentPercentage: 50,
    requiredInitialAmount: new Prisma.Decimal('1200.00'),
    amount: new Prisma.Decimal('1200.00'),
    method: 'E_WALLET',
    externalReference: 'PRIVATE-TRANSFER-REFERENCE',
    evidence: { publicId: 'private-proof', format: 'png' },
    idempotencyFingerprint: 'a'.repeat(64),
    submittedAt: new Date('2026-09-12T02:00:00.000Z'),
    reviewedAt: null,
    rejectionReason: null,
    reviewedBy: null,
    reservationId: null,
    paymentId: null,
    payment: null,
    reservation: null,
    unitHolds: [],
  };
}
type UpdateArgs = {
  where: { id: string };
  data: {
    status: 'APPROVED' | 'REJECTED';
    reviewedAt: Date;
    reviewedByUserId: string;
    rejectionReason?: string;
    reservationId?: string;
    paymentId?: string;
  };
};

const accountId = '6f4341e9-66bf-4e6a-b49f-579c2d4d0368';
const approval = { paymentAccountId: accountId };
const classification = {
  method: 'E_WALLET' as const,
  receivingAccountId: accountId,
  receivingAccountSnapshot: {
    institution: 'Example Wallet',
    method: 'E_WALLET' as const,
    accountName: 'Example Resort',
    accountNumber: 'EXAMPLE-ONLY',
  },
};
describe('BookingPaymentRequestReviewService', () => {
  let record: ReviewRecord;
  let tail: Promise<unknown>;
  const database = {
    bookingPaymentRequest: {
      findUnique: jest.fn<Promise<ReviewRecord | null>, [unknown]>(),
      findMany: jest.fn<Promise<ReviewRecord[]>, [unknown]>(),
      count: jest.fn<Promise<number>, [unknown]>(),
      update: jest.fn<Promise<void>, [UpdateArgs]>(),
    },
    paymentEvidence: { update: jest.fn() },
    payment: {
      create: jest.fn<Promise<{ id: string }>, [Prisma.PaymentCreateArgs]>(),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const reservations = {
    createFromReviewedPayment: jest.fn(),
    releasePaymentRequestHolds: jest.fn(),
  };
  const media = { createAuthenticatedImageUrl: jest.fn() };
  const publicRequests = new BookingPaymentRequestsService(
    database as unknown as PrismaService,
    media as unknown as MediaService,
    audit as unknown as AuditService,
    reservations as unknown as ReservationsService,
    {} as ReservationExpirationService,
    {} as never,
  );
  const accounts = { resolveForApproval: jest.fn() };
  const service = new BookingPaymentRequestReviewService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
    reservations as unknown as ReservationsService,
    publicRequests,
    accounts as unknown as PaymentAccountsService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    record = pendingRequest();
    accounts.resolveForApproval.mockResolvedValue(classification);
    tail = Promise.resolve();
    // Simulate serialized transactions for repeat/racing action behavior. Actual
    // advisory/exclusion enforcement still requires PostgreSQL verification.
    database.$transaction.mockImplementation((operation: unknown) => {
      if (Array.isArray(operation))
        return Promise.all(operation as Promise<unknown>[]);
      const result = tail.then(async () => {
        const before = { ...record };
        try {
          return await (operation as (tx: typeof database) => Promise<unknown>)(
            database,
          );
        } catch (error: unknown) {
          record = before;
          throw error;
        }
      });
      tail = result.catch(() => undefined);
      return result;
    });
    database.bookingPaymentRequest.findUnique.mockImplementation(() =>
      Promise.resolve(record),
    );
    database.bookingPaymentRequest.findMany.mockImplementation(() =>
      Promise.resolve([record]),
    );
    database.bookingPaymentRequest.count.mockResolvedValue(1);
    database.payment.create.mockResolvedValue({
      id: BOOKING_PAYMENT_APPROVED_EXAMPLE.paymentId!,
    });
    reservations.createFromReviewedPayment.mockResolvedValue({
      id: BOOKING_PAYMENT_APPROVED_EXAMPLE.reservationId,
      bookingReference: BOOKING_PAYMENT_APPROVED_EXAMPLE.bookingReference,
    });
    database.bookingPaymentRequest.update.mockImplementation(({ data }) => {
      record = {
        ...record,
        status: data.status,
        reviewedAt: data.reviewedAt,
        reviewedBy: {
          id: actor.sub,
          firstName: 'Ana',
          lastName: 'Reyes',
          email: 'ana@example.com',
        },
        rejectionReason: data.rejectionReason ?? null,
        reservationId: data.reservationId ?? null,
        paymentId: data.paymentId ?? null,
        payment: data.paymentId
          ? {
              receivingAccountId: accountId,
              receivingAccountSnapshot: classification.receivingAccountSnapshot,
            }
          : null,
        reservation: data.reservationId
          ? {
              bookingReference:
                BOOKING_PAYMENT_APPROVED_EXAMPLE.bookingReference!,
            }
          : null,
        unitHolds: [],
      };
      return Promise.resolve();
    });
    media.createAuthenticatedImageUrl.mockReturnValue(
      'https://signed.example/proof',
    );
  });

  it('rejects approval when the required client evidence is missing', async () => {
    record.evidence = null;
    await expect(service.approve(actor, id, approval, {})).rejects.toThrow(
      'evidence is missing',
    );
    expect(database.payment.create).not.toHaveBeenCalled();
  });

  it('verifies the saved full amount and links one confirmed booking/payment in the same transaction', async () => {
    const result = await service.approve(actor, id, approval, {});
    expect(result).toMatchObject({
      status: 'APPROVED',
      inventoryHeld: false,
      reservationId: BOOKING_PAYMENT_APPROVED_EXAMPLE.reservationId,
      paymentId: BOOKING_PAYMENT_APPROVED_EXAMPLE.paymentId,
      bookingReference: BOOKING_PAYMENT_APPROVED_EXAMPLE.bookingReference,
    });
    expect(reservations.createFromReviewedPayment).toHaveBeenCalledWith(
      database,
      id,
      snapshot,
      actor,
      {},
    );
    expect(database.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: new Prisma.Decimal('1200.00'),
          reservationId: BOOKING_PAYMENT_APPROVED_EXAMPLE.reservationId,
          recordedByUserId: actor.sub,
          receivedAt: record.submittedAt,
        }) as unknown,
      }),
    );
    expect(database.paymentEvidence.update).toHaveBeenCalledWith({
      where: { bookingPaymentRequestId: id },
      data: { paymentId: BOOKING_PAYMENT_APPROVED_EXAMPLE.paymentId },
    });
    expect(database.$queryRaw).toHaveBeenCalled();
    const audits = JSON.stringify(audit.record.mock.calls as unknown[][]);
    expect(audits).toContain('booking_payment_request.approved');
    expect(audits).toContain('payment.recorded');
    expect(audits).not.toContain('PRIVATE-TRANSFER-REFERENCE');
    expect(audits).not.toContain('private-proof');
    expect(audits).not.toContain(snapshot.contact.email);
  });

  it('approves a configured downpayment and records only the required initial amount', async () => {
    record = {
      ...pendingRequest(),
      paymentOption: 'DOWNPAYMENT',
      downpaymentPercentage: 50,
      requiredInitialAmount: new Prisma.Decimal('600.00'),
      amount: new Prisma.Decimal('600.00'),
      bookingSnapshot: {
        ...snapshot,
        policy: {
          fullPaymentRequired: false,
          downpaymentPercentage: 50,
          dayTourDailyCapacity: 100,
        },
      },
    };

    const result = await service.approve(actor, id, approval, {});

    expect(result.status).toBe('APPROVED');
    expect(database.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: new Prisma.Decimal('600.00'),
          purpose: 'RESERVATION_INITIAL',
        }) as unknown,
      }),
    );
  });

  it('repeating or racing approval does not create a second payment or booking', async () => {
    const results = await Promise.all([
      service.approve(actor, id, approval, {}),
      service.approve(actor, id, approval, {}),
    ]);
    expect(results[0].paymentId).toBe(results[1].paymentId);
    expect(database.payment.create).toHaveBeenCalledTimes(1);
    expect(reservations.createFromReviewedPayment).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(2);
  });

  it.each(['REJECTED', 'REQUIRES_RECONCILIATION'] as const)(
    'cannot approve %s requests',
    async (status) => {
      record.status = status;
      record.conflict =
        status === 'REQUIRES_RECONCILIATION' ? 'INVENTORY_UNAVAILABLE' : null;
      await expect(
        service.approve(actor, id, approval, {}),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(database.payment.create).not.toHaveBeenCalled();
      expect(reservations.createFromReviewedPayment).not.toHaveBeenCalled();
    },
  );

  it.each([
    'partial amount',
    'different quote',
    'different snapshot total',
    'different contact',
  ])('rejects inconsistent saved data: %s', async (condition) => {
    if (condition === 'partial amount')
      record.amount = new Prisma.Decimal('600.00');
    if (condition === 'different quote')
      record.quotedTotalAmount = new Prisma.Decimal('1000.00');
    if (condition === 'different snapshot total')
      record.totalAmount = new Prisma.Decimal('1300.00');
    if (condition === 'different contact')
      record.contactEmail = 'different@example.com';
    await expect(
      service.approve(actor, id, approval, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(database.payment.create).not.toHaveBeenCalled();
    expect(reservations.createFromReviewedPayment).not.toHaveBeenCalled();
  });

  it('does not finalize a request when payment persistence fails', async () => {
    database.payment.create.mockRejectedValueOnce(
      new Error('ledger write failed'),
    );
    await expect(service.approve(actor, id, approval, {})).rejects.toThrow(
      'ledger write failed',
    );
    expect(record.status).toBe('PENDING_REVIEW');
    expect(record.reservationId).toBeNull();
    expect(database.bookingPaymentRequest.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    await service.approve(actor, id, approval, {});
    expect(record.status).toBe('APPROVED');
  });

  it('rejects invalid holds without recording a payment', async () => {
    reservations.createFromReviewedPayment.mockRejectedValue(
      new ConflictException('Invalid held units'),
    );
    await expect(
      service.approve(actor, id, approval, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(record.status).toBe('PENDING_REVIEW');
    expect(database.payment.create).not.toHaveBeenCalled();
  });

  it.each(['PENDING_REVIEW', 'REQUIRES_RECONCILIATION'] as const)(
    'rejects %s with hold release and no verified payment',
    async (status) => {
      record.status = status;
      record.conflict =
        status === 'REQUIRES_RECONCILIATION' ? 'PRICE_CHANGED' : null;
      expect(
        await service.reject(
          actor,
          id,
          { reason: 'Does not match transfer' },
          {},
        ),
      ).toMatchObject({
        status: 'REJECTED',
        inventoryHeld: false,
        rejectionReason: 'Does not match transfer',
        reservationId: null,
        paymentId: null,
      });
      expect(reservations.releasePaymentRequestHolds).toHaveBeenCalledWith(
        database,
        id,
        snapshot,
      );
      expect(database.payment.create).not.toHaveBeenCalled();
      expect(
        JSON.stringify(audit.record.mock.calls as unknown[][]),
      ).not.toContain('Does not match transfer');
    },
  );

  it('preserves reviewed decisions on retries and opposing actions', async () => {
    await service.reject(actor, id, { reason: 'Invalid proof' }, {});
    await service.reject(actor, id, { reason: 'Invalid proof' }, {});
    expect(reservations.releasePaymentRequestHolds).toHaveBeenCalledTimes(1);
    await expect(
      service.reject(actor, id, { reason: 'Changed reason' }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.approve(actor, id, approval, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(database.payment.create).not.toHaveBeenCalled();
  });

  it('reject cannot overwrite a concurrent successful approval', async () => {
    const results = await Promise.allSettled([
      service.approve(actor, id, approval, {}),
      service.reject(actor, id, { reason: 'Invalid proof' }, {}),
    ]);
    expect(results.map((result) => result.status)).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(record.status).toBe('APPROVED');
    expect(reservations.releasePaymentRequestHolds).not.toHaveBeenCalled();
  });

  it('a response signing failure is retryable after successful conversion', async () => {
    media.createAuthenticatedImageUrl.mockImplementationOnce(() => {
      throw new Error('Signing unavailable');
    });
    await expect(service.approve(actor, id, approval, {})).rejects.toThrow(
      'Signing unavailable',
    );
    expect(record.status).toBe('APPROVED');
    await service.approve(actor, id, approval, {});
    expect(database.payment.create).toHaveBeenCalledTimes(1);
  });

  it('rejects an inactive selection before creating a booking or payment', async () => {
    accounts.resolveForApproval.mockRejectedValueOnce(
      new ConflictException('Receiving account is inactive'),
    );
    await expect(service.approve(actor, id, approval, {})).rejects.toThrow(
      'inactive',
    );
    expect(reservations.createFromReviewedPayment).not.toHaveBeenCalled();
    expect(database.payment.create).not.toHaveBeenCalled();
    expect(record.status).toBe('PENDING_REVIEW');
  });

  it('preserves the financial classification after account deactivation and rejects a changed retry', async () => {
    await service.approve(actor, id, approval, {});
    accounts.resolveForApproval.mockRejectedValue(
      new ConflictException('inactive'),
    );
    await expect(
      service.approve(actor, id, approval, {}),
    ).resolves.toMatchObject({ receivingAccountId: accountId });
    await expect(
      service.approve(
        actor,
        id,
        { paymentAccountId: 'c988deee-f15f-43d7-857c-345f6e2015b4' },
        {},
      ),
    ).rejects.toThrow('classification cannot be changed');
    expect(accounts.resolveForApproval).toHaveBeenCalledTimes(1);
    expect(database.payment.create).toHaveBeenCalledTimes(1);
    expect(database.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining(classification) as unknown,
      }),
    );
  });

  it('paginates reconciliation requests separately from the normal queue', async () => {
    record.status = 'REQUIRES_RECONCILIATION';
    record.conflict = 'AMOUNT_MISMATCH';
    const result = await service.findAll({
      status: 'REQUIRES_RECONCILIATION',
      page: 2,
      limit: 10,
    });
    expect(result).toMatchObject({
      data: [{ status: 'REQUIRES_RECONCILIATION' }],
      pagination: { page: 2, limit: 10, total: 1, totalPages: 1 },
    });
    expect(database.bookingPaymentRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'REQUIRES_RECONCILIATION' },
        skip: 10,
        take: 10,
      }),
    );
  });

  it('returns not found before mutation for nonexistent request IDs', async () => {
    database.bookingPaymentRequest.findUnique.mockResolvedValue(null);
    await expect(service.findOne(id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.approve(actor, id, approval, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(database.payment.create).not.toHaveBeenCalled();
  });
});
