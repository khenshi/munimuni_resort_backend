import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { MediaService } from '../media/media.service';
import { MediaProviderError } from '../media/media.types';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationsService } from '../reservations/reservations.service';
import {
  BookingPaymentRequestsService,
  RequestRecord,
} from './booking-payment-requests.service';
import { SubmitBookingPaymentRequestDto } from './dto/booking-payment-requests.dto';

const snapshot = {
  version: 3 as const,
  package: {
    id: '0cbf350d-edcf-49d0-b596-6e42a45be829',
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
  policy: {
    fullPaymentRequired: true,
    dayTourDailyCapacity: 100,
  },
  schedule: { checkInTime: '08:00', checkOutTime: '17:00' },
};

const input = SubmitBookingPaymentRequestDto.schema.parse({
  holdReference: 'HOLD-0123456789ABCDEF',
  amount: '1200.00',
  externalReference: 'GCASH-123',
  idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
});
const file = { buffer: Buffer.from('validated-proof') } as Express.Multer.File;

function hold(status: 'ACTIVE' | 'EXPIRED' = 'ACTIVE') {
  return {
    id: 'b7e62f96-5795-4d9e-9f43-5e6fba7f7f1a',
    status,
    bookingSnapshot: snapshot,
    totalAmount: new Prisma.Decimal('1200.00'),
    paymentOption: 'FULL' as const,
    downpaymentPercentage: 50,
    requiredInitialAmount: new Prisma.Decimal('1200.00'),
    expiresAt: new Date(
      status === 'ACTIVE'
        ? '2099-10-01T00:10:00.000Z'
        : '2026-09-01T00:10:00.000Z',
    ),
    paymentRequest: null,
  };
}

describe('BookingPaymentRequestsService', () => {
  const database = {
    bookingPaymentRequest: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    checkoutHold: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    reservationUnitAssignment: { updateMany: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const media = {
    uploadAuthenticatedImage: jest.fn(),
    deleteAuthenticatedImage: jest.fn(),
    createAuthenticatedImageUrl: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const reservations = {
    expireStaleCheckoutHolds: jest.fn(),
    releaseVoucherForCheckoutHold: jest.fn(),
  };
  const logger = { error: jest.fn() };
  const service = new BookingPaymentRequestsService(
    database as unknown as PrismaService,
    media as unknown as MediaService,
    audit as unknown as AuditService,
    reservations as unknown as ReservationsService,
    logger as never,
  );

  let stored: RequestRecord;

  beforeEach(() => {
    jest.resetAllMocks();
    stored = {
      id: 'e5a0b1a6-5b4d-47bd-92b8-6c3ec7406f6a',
      reference: 'PAYREQ-A1B2C3D4E5F60708',
      status: 'PENDING_REVIEW',
      rejectionCode: null,
      requiredInitialAmount: new Prisma.Decimal('1200.00'),
      amount: new Prisma.Decimal('1200.00'),
      externalReference: 'GCASH-123',
      submittedAt: new Date('2026-09-12T02:00:00.000Z'),
      reviewedAt: null,
      rejectionReason: null,
      evidence: { publicId: 'private-proof', format: 'png' },
      idempotencyFingerprint: 'a'.repeat(64),
      reservation: null,
      checkoutHold: {
        reference: 'HOLD-0123456789ABCDEF',
        status: 'CONVERTED',
        bookingSnapshot: snapshot,
        totalAmount: new Prisma.Decimal('1200.00'),
        paymentOption: 'FULL',
        downpaymentPercentage: 50,
        requiredInitialAmount: new Prisma.Decimal('1200.00'),
        expiresAt: new Date('2099-10-01T00:10:00.000Z'),
      },
      unitHolds: [],
    } as unknown as RequestRecord;
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        operation(database),
    );
    database.bookingPaymentRequest.findUnique.mockResolvedValue(null);
    database.bookingPaymentRequest.create.mockImplementation(
      (args: Prisma.BookingPaymentRequestCreateArgs) => {
        const data = args.data as {
          status?: RequestRecord['status'];
          rejectionCode?: RequestRecord['rejectionCode'];
          reviewedAt?: RequestRecord['reviewedAt'];
          rejectionReason?: RequestRecord['rejectionReason'];
        };
        return Promise.resolve({
          ...stored,
          status: data.status ?? 'PENDING_REVIEW',
          rejectionCode: data.rejectionCode ?? null,
          reviewedAt: data.reviewedAt ?? null,
          rejectionReason: data.rejectionReason ?? null,
          unitHolds: data.status === 'PENDING_REVIEW' ? stored.unitHolds : [],
        });
      },
    );
    database.checkoutHold.findUnique.mockResolvedValue(hold());
    database.checkoutHold.update.mockResolvedValue(undefined);
    database.reservationUnitAssignment.updateMany.mockResolvedValue({
      count: 1,
    });
    media.uploadAuthenticatedImage.mockResolvedValue({
      providerAssetId: 'private-asset-id',
      publicId: 'private-proof',
      format: 'png',
      mimeType: 'image/png',
      width: 800,
      height: 600,
      sizeBytes: 1000,
    });
    media.createAuthenticatedImageUrl.mockReturnValue(
      'https://signed.example/proof',
    );
  });

  it('converts an active hold into a pending review request and keeps units held', async () => {
    const response = await service.submit(file, input, {});
    const stringMatcher: unknown = expect.any(String);
    expect(response).toMatchObject({
      status: 'PENDING_REVIEW',
      inventoryHeld: true,
      requiredInitialAmount: '1200.00',
    });
    expect(database.bookingPaymentRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'PENDING_REVIEW',
          checkoutHoldId: stringMatcher,
        }) as unknown,
      }) as unknown,
    );
    expect(database.checkoutHold.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CONVERTED' }) as unknown,
      }) as unknown,
    );
    expect(database.reservationUnitAssignment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          checkoutHoldId: null,
          bookingPaymentRequestId: stringMatcher,
        },
      }) as unknown,
    );
  });

  it('rereads the hold after acquiring its lock so cancellation cannot be overwritten', async () => {
    database.checkoutHold.findUnique
      .mockResolvedValueOnce(hold())
      .mockResolvedValueOnce(hold('EXPIRED'));
    const response = await service.submit(file, input, {});
    expect(response.status).toBe('REJECTED');
    expect(response.rejectionCode).toBe('PAYMENT_WINDOW_EXPIRED');
    expect(database.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(
      database.checkoutHold.findUnique.mock.invocationCallOrder[1],
    );
    expect(database.checkoutHold.findUnique).toHaveBeenCalledTimes(2);
  });

  it('rejects a proof submitted after the hold expires and releases inventory', async () => {
    database.checkoutHold.findUnique.mockResolvedValue(hold('EXPIRED'));
    const response = await service.submit(file, input, {});
    expect(response).toMatchObject({
      status: 'REJECTED',
      rejectionCode: 'PAYMENT_WINDOW_EXPIRED',
      inventoryHeld: false,
    });
    expect(database.reservationUnitAssignment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { blocksAvailability: false } }),
    );
  });

  it('rejects a mismatched amount without creating a payment or reservation', async () => {
    database.checkoutHold.findUnique.mockResolvedValue(hold());
    const response = await service.submit(
      file,
      { ...input, amount: '600.00' },
      {},
    );
    expect(response).toMatchObject({
      status: 'REJECTED',
      rejectionCode: 'AMOUNT_MISMATCH',
      bookingReference: null,
    });
    expect(reservations.releaseVoucherForCheckoutHold).toHaveBeenCalledWith(
      database,
      expect.any(String),
      'Payment proof rejected because the amount did not match',
    );
  });

  it('replays an identical idempotency key without uploading again', async () => {
    await service.submit(file, input, {});
    stored.idempotencyFingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.holdReference,
          input.amount,
          input.externalReference,
          createHash('sha256').update(file.buffer).digest('hex'),
        ]),
      )
      .digest('hex');
    database.bookingPaymentRequest.findUnique.mockResolvedValue(stored);
    const replay = await service.submit(file, input, {});
    expect(replay.reference).toBe(stored.reference);
    expect(media.uploadAuthenticatedImage).toHaveBeenCalledTimes(1);
  });

  it('rejects an idempotency key reused for different proof data', async () => {
    await service.submit(file, input, {});
    database.bookingPaymentRequest.findUnique.mockResolvedValue(stored);
    await expect(
      service.submit(file, { ...input, amount: '600.00' }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects missing proof before database work', async () => {
    await expect(service.submit(undefined, input, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(database.bookingPaymentRequest.findUnique).not.toHaveBeenCalled();
  });

  it('maps media upload failures to a gateway error and does not start a transaction', async () => {
    media.uploadAuthenticatedImage.mockRejectedValue(
      new MediaProviderError('upload'),
    );
    await expect(service.submit(file, input, {})).rejects.toThrow(
      'Private media storage upload failed',
    );
    expect(database.$transaction).not.toHaveBeenCalled();
  });
});
