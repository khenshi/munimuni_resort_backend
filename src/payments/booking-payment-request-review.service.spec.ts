import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationsService } from '../reservations/reservations.service';
import { PaymentAccountsService } from '../settings/payment-accounts.service';
import type { NotificationPublisherService } from '../notifications/notification-publisher.service';
import { BookingPaymentRequestsService } from './booking-payment-requests.service';
import {
  BookingPaymentRequestReviewService,
  ReviewRecord,
} from './booking-payment-request-review.service';

const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: ['payments:review'],
  mustChangePassword: false,
};
const id = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const packageId = '0cbf350d-edcf-49d0-b596-6e42a45be829';
const accountId = '6f4341e9-66bf-4e6a-b49f-579c2d4d0368';
const snapshot = {
  version: 3 as const,
  package: {
    id: packageId,
    name: 'Basic Day Tour',
    type: 'DAY_TOUR' as const,
    pricingMode: 'PER_PERSON' as const,
    basePrice: null,
    entrancePricePerGuest: '600.00',
    includedGuests: null,
    inclusions: [],
    accommodationRequirements: [],
  },
  stay: {
    startDate: '2026-10-01',
    endDate: '2026-10-02',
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
    chargedEntranceGuestCount: 2,
    packageSubtotal: '0.00',
    entranceSubtotal: '1200.00',
    extrasSubtotal: '0.00',
    totalAmount: '1200.00',
  },
  policy: { fullPaymentRequired: true, dayTourDailyCapacity: 100 },
  schedule: { checkInTime: '08:00', checkOutTime: '17:00' },
};

function pendingRequest(): ReviewRecord {
  return {
    id,
    reference: 'PAYREQ-A1B2C3D4E5F60708',
    status: 'PENDING_REVIEW',
    rejectionCode: null,
    requiredInitialAmount: new Prisma.Decimal('1200.00'),
    amount: new Prisma.Decimal('1200.00'),
    externalReference: 'PRIVATE-TRANSFER-REFERENCE',
    submittedAt: new Date('2026-09-12T02:00:00.000Z'),
    reviewedAt: null,
    rejectionReason: null,
    evidence: { publicId: 'private-proof', format: 'png' },
    idempotencyFingerprint: 'a'.repeat(64),
    reservation: null,
    payment: null,
    checkoutHold: {
      id: 'b5dd8f90-a0c1-4e34-9c78-01cb4d5e9f12',
      reference: 'HOLD-0123456789ABCDEF',
      status: 'CONVERTED',
      expiresAt: new Date('2099-10-01T00:10:00.000Z'),
      packageId,
      packageType: 'DAY_TOUR',
      startDate: new Date('2026-10-01T00:00:00.000Z'),
      endDate: new Date('2026-10-02T00:00:00.000Z'),
      guestCount: 2,
      contactEmail: 'maria@example.com',
      bookingSnapshot: snapshot,
      totalAmount: new Prisma.Decimal('1200.00'),
      paymentOption: 'FULL',
      downpaymentPercentage: 50,
      requiredInitialAmount: new Prisma.Decimal('1200.00'),
    },
    reviewedBy: null,
    unitHolds: [],
  } as unknown as ReviewRecord;
}

describe('BookingPaymentRequestReviewService', () => {
  const database = {
    bookingPaymentRequest: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    payment: { create: jest.fn() },
    paymentEvidence: { update: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const reservations = {
    expireStaleCheckoutHolds: jest.fn(),
    createFromReviewedPayment: jest.fn(),
    releasePaymentRequestHolds: jest.fn(),
    replacePaymentRequestAssignments: jest.fn(),
  };
  const requests = { toPublicResponse: jest.fn() };
  const accounts = { resolveForApproval: jest.fn() };
  const notifications = { publish: jest.fn() };
  const service = new BookingPaymentRequestReviewService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
    reservations as unknown as ReservationsService,
    requests as unknown as BookingPaymentRequestsService,
    accounts as unknown as PaymentAccountsService,
    notifications as unknown as NotificationPublisherService,
  );
  let record: ReviewRecord;

  beforeEach(() => {
    jest.resetAllMocks();
    record = pendingRequest();
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        operation(database),
    );
    database.bookingPaymentRequest.findUnique.mockImplementation(() =>
      Promise.resolve(record),
    );
    database.bookingPaymentRequest.findMany.mockResolvedValue([record]);
    database.bookingPaymentRequest.count.mockResolvedValue(1);
    database.bookingPaymentRequest.update.mockImplementation(
      (args: Prisma.BookingPaymentRequestUpdateArgs) => {
        const data = args.data as {
          status: ReviewRecord['status'];
          rejectionCode?: ReviewRecord['rejectionCode'];
          reviewedAt?: ReviewRecord['reviewedAt'];
          rejectionReason?: ReviewRecord['rejectionReason'];
          reservationId?: string;
          paymentId?: string;
        };
        record = {
          ...record,
          status: data.status,
          rejectionCode: data.rejectionCode ?? record.rejectionCode,
          reviewedAt: data.reviewedAt ?? record.reviewedAt,
          rejectionReason: data.rejectionReason ?? record.rejectionReason,
          reservationId: data.reservationId ?? null,
          paymentId: data.paymentId ?? null,
        };
        return Promise.resolve(record);
      },
    );
    database.payment.create.mockResolvedValue({
      id: '7aa3c7f0-a75e-4e53-bd35-c4d45aa7b62a',
    });
    reservations.createFromReviewedPayment.mockResolvedValue({
      id: 'f20da8e0-24b0-4379-a13f-fdb3ac7fe607',
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
    });
    accounts.resolveForApproval.mockResolvedValue({
      method: 'E_WALLET',
      receivingAccountId: accountId,
      receivingAccountSnapshot: {
        institution: 'Example Wallet',
        method: 'E_WALLET',
        accountName: 'Example Resort',
        accountNumber: 'EXAMPLE-ONLY',
      },
    });
    requests.toPublicResponse.mockImplementation((value: ReviewRecord) => ({
      reference: value.reference,
      status: value.status,
      rejectionCode: value.rejectionCode,
      inventoryHeld: value.status === 'PENDING_REVIEW',
      requiredInitialAmount: value.requiredInitialAmount.toFixed(2),
      amount: value.amount.toFixed(2),
      bookingReference: null,
    }));
  });

  it('approves one pending request into one reservation and payment', async () => {
    const result = await service.approve(
      actor,
      id,
      { paymentAccountId: accountId },
      {},
    );
    expect(result).toMatchObject({ status: 'APPROVED', inventoryHeld: false });
    expect(reservations.createFromReviewedPayment).toHaveBeenCalledWith(
      database,
      id,
      snapshot,
      actor,
      {},
      record.checkoutHold.id,
    );
    expect(database.payment.create).toHaveBeenCalledTimes(1);
    expect(notifications.publish).toHaveBeenCalledWith(
      database,
      expect.objectContaining({
        action: 'RESERVATION_CREATED',
        targetId: 'f20da8e0-24b0-4379-a13f-fdb3ac7fe607',
      }),
    );
    expect(notifications.publish.mock.invocationCallOrder[0]).toBeGreaterThan(
      database.payment.create.mock.invocationCallOrder[0],
    );
    expect(database.bookingPaymentRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'APPROVED' }) as unknown,
      }) as unknown,
    );
  });

  it('rejects a pending request and releases its held units', async () => {
    const result = await service.reject(
      actor,
      id,
      { reason: 'Payment proof could not be verified' },
      {},
    );
    expect(result).toMatchObject({
      status: 'REJECTED',
      rejectionCode: 'PAYMENT_PROOF_INVALID',
      inventoryHeld: false,
    });
    expect(reservations.releasePaymentRequestHolds).toHaveBeenCalledWith(
      database,
      id,
      snapshot,
    );
    expect(database.payment.create).not.toHaveBeenCalled();
  });

  it('does not approve an already rejected request', async () => {
    record.status = 'REJECTED';
    await expect(
      service.approve(actor, id, { paymentAccountId: accountId }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(database.payment.create).not.toHaveBeenCalled();
  });

  it('does not approve an already reviewed request with a changed classification', async () => {
    record.status = 'APPROVED';
    record.payment = {
      receivingAccountId: 'c988deee-f15f-43d7-857c-345f6e2015b4',
      receivingAccountSnapshot: null,
    };
    await expect(
      service.approve(actor, id, { paymentAccountId: accountId }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(database.payment.create).not.toHaveBeenCalled();
  });

  it('preserves an already approved retry without a second payment', async () => {
    record.status = 'APPROVED';
    record.payment = {
      receivingAccountId: accountId,
      receivingAccountSnapshot: null,
    };
    const result = await service.approve(
      actor,
      id,
      { paymentAccountId: accountId },
      {},
    );
    expect(result.status).toBe('APPROVED');
    expect(database.payment.create).not.toHaveBeenCalled();
    expect(notifications.publish).not.toHaveBeenCalled();
  });

  it('returns not found before review mutation', async () => {
    database.bookingPaymentRequest.findUnique.mockResolvedValue(null);
    await expect(service.findOne(id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.approve(actor, id, { paymentAccountId: accountId }, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
