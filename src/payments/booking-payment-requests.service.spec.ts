import { createHash } from 'node:crypto';
import {
  BadRequestException,
  BadGatewayException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { MediaService } from '../media/media.service';
import { MediaProviderError } from '../media/media.types';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationsService } from '../reservations/reservations.service';
import { ReservationExpirationService } from '../reservations/reservation-expiration.service';
import {
  BookingPaymentRequestsService,
  RequestRecord,
} from './booking-payment-requests.service';
import { bookingPaymentSnapshotSchema } from '../reservations/booking-payment-snapshot';
import { BOOKING_PAYMENT_REQUEST_EXAMPLE } from './booking-payment-requests.examples';
import { SubmitBookingPaymentRequestDto } from './dto/booking-payment-requests.dto';

const snapshot = {
  version: 1 as const,
  ...BOOKING_PAYMENT_REQUEST_EXAMPLE.booking,
  policy: { fullPaymentRequired: true as const, dayTourDailyCapacity: 100 },
};
const input = SubmitBookingPaymentRequestDto.schema.parse({
  packageId: snapshot.package.id,
  startDate: snapshot.stay.startDate,
  guestCount: '2',
  ...snapshot.contact,
  firstName: 'Maria',
  lastName: 'Santos',
  quotedTotalAmount: '1200.00',
  amount: '1200.00',
  externalReference: 'GCASH-123',
  idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
});
const file = { buffer: Buffer.from('validated-proof') } as Express.Multer.File;

describe('BookingPaymentRequestsService', () => {
  const database = {
    reservationUnitOccupancy: { findMany: jest.fn().mockResolvedValue([]) },
    bookingPaymentRequest: {
      findUnique: jest.fn<Promise<RequestRecord | null>, [unknown]>(),
      findFirst: jest.fn<Promise<RequestRecord | null>, [unknown]>(),
      create: jest.fn<
        Promise<RequestRecord>,
        [Prisma.BookingPaymentRequestCreateArgs]
      >(),
    },
    accommodationUnit: { findMany: jest.fn() },
    reservationUnitAssignment: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const media = {
    uploadAuthenticatedImage: jest.fn(),
    deleteAuthenticatedImage: jest.fn(),
    createAuthenticatedImageUrl: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const reservations = { preparePaymentRequest: jest.fn() };
  const expiration = { expireDue: jest.fn() };
  const logger = { error: jest.fn() };
  const service = new BookingPaymentRequestsService(
    database as unknown as PrismaService,
    media as unknown as MediaService,
    audit as unknown as AuditService,
    reservations as unknown as ReservationsService,
    expiration as unknown as ReservationExpirationService,
    logger as never,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    database.reservationUnitOccupancy.findMany.mockResolvedValue([]);
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        operation(database),
    );
    database.bookingPaymentRequest.findUnique.mockResolvedValue(null);
    database.bookingPaymentRequest.create.mockImplementation(({ data }) =>
      Promise.resolve({
        reference: data.reference,
        status: data.status ?? 'PENDING_REVIEW',
        conflict: data.conflict ?? null,
        bookingSnapshot: bookingPaymentSnapshotSchema.parse(
          data.bookingSnapshot,
        ),
        method: data.method,
        evidence: {
          publicId: data.evidence!.create!.publicId,
          format: data.evidence!.create!.format,
        },
        idempotencyFingerprint: data.idempotencyFingerprint,
        amount: new Prisma.Decimal(data.amount),
        totalAmount: new Prisma.Decimal(data.totalAmount),
        quotedTotalAmount: new Prisma.Decimal(data.quotedTotalAmount),
        paymentOption: data.paymentOption,
        downpaymentPercentage: data.downpaymentPercentage,
        requiredInitialAmount: new Prisma.Decimal(data.requiredInitialAmount),
        submittedAt: new Date(),
        reviewedAt: null,
        rejectionReason: null,
        reservation: null,
      }),
    );
    reservations.preparePaymentRequest.mockResolvedValue({
      snapshot,
      available: true,
    });
    database.accommodationUnit.findMany.mockResolvedValue([]);
    database.reservationUnitAssignment.findMany.mockResolvedValue([]);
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

  async function submit(dto = input) {
    return service.submit(file, dto, {});
  }
  function stored(): Promise<RequestRecord> {
    return database.bookingPaymentRequest.create.mock.results[0]
      .value as Promise<RequestRecord>;
  }

  it('holds day-tour capacity via a review request without creating a reservation', async () => {
    const response = await submit();
    expect(response).toMatchObject({
      status: 'PENDING_REVIEW',
      inventoryHeld: true,
      bookingReference: null,
      amount: '1200.00',
    });
    expect(database.bookingPaymentRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          packageType: 'DAY_TOUR',
          bookingSnapshot: snapshot,
          unitHolds: undefined,
        }) as unknown,
      }),
    );
    expect(audit.record).toHaveBeenCalledTimes(1);
    const auditCalls = audit.record.mock.calls as unknown[][];
    const auditDetails = auditCalls[0][0];
    expect(JSON.stringify(auditDetails)).not.toContain(input.email);
    expect(JSON.stringify(auditDetails)).not.toContain('private-proof');
    expect(media.deleteAuthenticatedImage).not.toHaveBeenCalled();
  });

  it('calculates and holds the configured downpayment amount', async () => {
    const downpaymentSnapshot = {
      ...snapshot,
      policy: {
        fullPaymentRequired: false,
        downpaymentPercentage: 50,
        dayTourDailyCapacity: 100,
      },
    };
    reservations.preparePaymentRequest.mockResolvedValue({
      snapshot: downpaymentSnapshot,
      available: true,
    });

    const response = await submit({
      ...input,
      paymentOption: 'DOWNPAYMENT',
      amount: '600.00',
    });

    expect(response).toMatchObject({
      paymentOption: 'DOWNPAYMENT',
      downpaymentPercentage: 50,
      requiredInitialAmount: '600.00',
      amount: '600.00',
    });
    expect(database.bookingPaymentRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          paymentOption: 'DOWNPAYMENT',
          downpaymentPercentage: 50,
          requiredInitialAmount: new Prisma.Decimal('600.00'),
        }) as unknown,
      }),
    );
  });

  it.each([
    ['PRICE_CHANGED', { quotedTotalAmount: '1000.00' }, true],
    ['AMOUNT_MISMATCH', { amount: '600.00' }, true],
    ['INVENTORY_UNAVAILABLE', {}, false],
  ])(
    'preserves proof without a hold for %s',
    async (conflict, changes, available) => {
      reservations.preparePaymentRequest.mockResolvedValue({
        snapshot,
        available,
      });
      expect(await submit({ ...input, ...changes })).toMatchObject({
        status: 'REQUIRES_RECONCILIATION',
        conflict,
        inventoryHeld: false,
        bookingReference: null,
      });
      expect(database.accommodationUnit.findMany).not.toHaveBeenCalled();
      expect(media.deleteAuthenticatedImage).not.toHaveBeenCalled();
    },
  );

  it('locks units and selects only non-overlapping physical units', async () => {
    const typeId = 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38';
    reservations.preparePaymentRequest.mockResolvedValue({
      snapshot: {
        ...snapshot,
        package: {
          ...snapshot.package,
          type: 'OVERNIGHT',
          accommodationRequirements: [
            {
              accommodationTypeId: typeId,
              accommodationTypeName: 'Room',
              maxGuestsPerUnit: 2,
              quantity: 1,
            },
          ],
        },
        stay: { ...snapshot.stay, numberOfNights: 1 },
      },
      available: true,
    });
    database.accommodationUnit.findMany.mockResolvedValue([
      { id: 'unit-a', accommodationTypeId: typeId },
      { id: 'unit-b', accommodationTypeId: typeId },
    ]);
    database.reservationUnitAssignment.findMany.mockResolvedValue([
      { accommodationUnitId: 'unit-a' },
    ]);
    await submit();
    expect(database.$queryRaw).toHaveBeenCalledTimes(3);
    expect(
      database.bookingPaymentRequest.create.mock.calls[0][0].data.unitHolds
        .create,
    ).toEqual([
      expect.objectContaining({
        accommodationUnitId: 'unit-b',
        blocksAvailability: true,
      }),
    ]);
  });

  it('does not hold a candidate deactivated while waiting for its unit lock', async () => {
    const typeId = 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38';
    reservations.preparePaymentRequest.mockResolvedValue({
      snapshot: {
        ...snapshot,
        package: {
          ...snapshot.package,
          accommodationRequirements: [
            {
              accommodationTypeId: typeId,
              accommodationTypeName: 'Room',
              maxGuestsPerUnit: 2,
              quantity: 1,
            },
          ],
        },
      },
      available: true,
    });
    database.accommodationUnit.findMany
      .mockResolvedValueOnce([{ id: 'unit-a', accommodationTypeId: typeId }])
      .mockResolvedValueOnce([]);
    expect(await submit()).toMatchObject({
      inventoryHeld: false,
      conflict: 'INVENTORY_UNAVAILABLE',
    });
    expect(
      database.bookingPaymentRequest.create.mock.calls[0][0].data.unitHolds,
    ).toBeUndefined();
  });

  it('retains proof for reconciliation if no concrete unit spans the stay', async () => {
    reservations.preparePaymentRequest.mockResolvedValue({
      snapshot: {
        ...snapshot,
        package: {
          ...snapshot.package,
          accommodationRequirements: [
            {
              accommodationTypeId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
              accommodationTypeName: 'Room',
              maxGuestsPerUnit: 2,
              quantity: 1,
            },
          ],
        },
      },
      available: true,
    });
    expect(await submit()).toMatchObject({
      conflict: 'INVENTORY_UNAVAILABLE',
      inventoryHeld: false,
    });
    expect(
      database.bookingPaymentRequest.create.mock.calls[0][0].data.unitHolds,
    ).toBeUndefined();
  });

  it('replays an identical key without another upload, hold, or audit', async () => {
    const first = await submit();
    database.bookingPaymentRequest.findUnique.mockResolvedValue(await stored());
    const replay = await submit();
    expect(replay.reference).toBe(first.reference);
    expect(media.uploadAuthenticatedImage).toHaveBeenCalledTimes(1);
    expect(database.bookingPaymentRequest.create).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
    await expect(submit({ ...input, guestCount: 3 })).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(
      service.submit(
        { ...file, buffer: Buffer.from('other-proof') },
        input,
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rechecks idempotency under lock and cleans up an unused concurrent upload', async () => {
    await submit();
    const winner = await stored();
    jest.clearAllMocks();
    database.bookingPaymentRequest.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(winner);
    const response = await submit();
    expect(response.reference).toBe(winner.reference);
    expect(database.bookingPaymentRequest.create).not.toHaveBeenCalled();
    expect(reservations.preparePaymentRequest).not.toHaveBeenCalled();
    expect(media.deleteAuthenticatedImage).toHaveBeenCalledWith(
      'private-proof',
    );
  });

  it('cleans up private media after a rolled-back write', async () => {
    database.bookingPaymentRequest.create.mockRejectedValue(
      new Error('database unavailable'),
    );
    await expect(submit()).rejects.toThrow('database unavailable');
    expect(media.deleteAuthenticatedImage).toHaveBeenCalledWith(
      'private-proof',
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns sanitized provider errors without starting a booking transaction', async () => {
    media.uploadAuthenticatedImage.mockRejectedValue(
      new MediaProviderError('upload'),
    );
    await expect(submit()).rejects.toBeInstanceOf(BadGatewayException);
    expect(database.$transaction).not.toHaveBeenCalled();
    expect(database.bookingPaymentRequest.create).not.toHaveBeenCalled();
  });

  it('maps private signing errors without deleting committed evidence', async () => {
    media.createAuthenticatedImageUrl.mockImplementation(() => {
      throw new MediaProviderError('sign');
    });
    await expect(submit()).rejects.toBeInstanceOf(BadGatewayException);
    expect(media.deleteAuthenticatedImage).not.toHaveBeenCalled();
  });

  it('never deletes committed proof if response signing fails', async () => {
    media.createAuthenticatedImageUrl.mockImplementation(() => {
      throw new Error('signing unavailable');
    });
    await expect(submit()).rejects.toThrow('signing unavailable');
    expect(database.bookingPaymentRequest.create).toHaveBeenCalledTimes(1);
    expect(media.deleteAuthenticatedImage).not.toHaveBeenCalled();
  });

  it('rejects missing proof before database work', async () => {
    await expect(service.submit(undefined, input, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(database.bookingPaymentRequest.findUnique).not.toHaveBeenCalled();
  });

  it('uses only the reference for lookup with generic missing-reference failures', async () => {
    database.bookingPaymentRequest.findFirst.mockResolvedValue(null);
    await expect(
      service.lookup({
        reference: 'PAYREQ-A1B2C3D4E5F60708',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await submit();
    database.bookingPaymentRequest.findFirst.mockResolvedValue(await stored());
    expect(
      await service.lookup({
        reference: 'PAYREQ-A1B2C3D4E5F60708',
      }),
    ).toMatchObject({ inventoryHeld: true });
    expect(database.bookingPaymentRequest.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          reference: 'PAYREQ-A1B2C3D4E5F60708',
        },
      }),
    );
  });
  it('replays legacy fingerprints without guest method input after staff classification changes it', async () => {
    await service.submit(file, input, {});
    const saved = await (database.bookingPaymentRequest.create.mock.results[0]
      .value as Promise<RequestRecord>);
    const legacyHash = createHash('sha256')
      .update(
        JSON.stringify([
          input.packageId,
          input.startDate,
          input.endDate ?? null,
          input.guestCount,
          input.firstName,
          input.lastName,
          input.email,
          input.phone,
          input.specialRequests ?? null,
          input.selectedExtras,
          input.quotedTotalAmount,
          input.paymentOption ?? 'FULL',
          input.amount,
          'E_WALLET',
          input.externalReference,
          createHash('sha256').update(file.buffer).digest('hex'),
        ]),
      )
      .digest('hex');
    database.bookingPaymentRequest.findUnique.mockResolvedValue({
      ...saved,
      method: 'BANK_TRANSFER',
      status: 'APPROVED',
      idempotencyFingerprint: legacyHash,
    });
    await expect(service.submit(file, input, {})).resolves.toMatchObject({
      status: 'APPROVED',
      method: 'BANK_TRANSFER',
    });
    expect(database.bookingPaymentRequest.create).toHaveBeenCalledTimes(1);
    expect(media.uploadAuthenticatedImage).toHaveBeenCalledTimes(1);
    await expect(
      service.submit({ ...file, buffer: Buffer.from('changed') }, input, {}),
    ).rejects.toThrow('different checkout submission');
  });
});
