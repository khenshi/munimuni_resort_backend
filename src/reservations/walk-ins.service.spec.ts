import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import type { AccessTokenPayload } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { MediaService } from '../media/media.service';
import { ImageFileValidator } from '../media/image-file.validator';
import { MediaProviderError } from '../media/media.types';
import { PinoLogger } from 'nestjs-pino';
import { BOOKING_PAYMENT_REQUEST_EXAMPLE } from '../payments/booking-payment-requests.examples';
import { ReservationsService } from './reservations.service';
import { ReservationManagementService } from './reservation-management.service';
import { ReservationConfirmationService } from './reservation-confirmation.service';
import { CreateWalkInDto } from './dto/walk-ins.dto';
import { WalkInsService } from './walk-ins.service';

const actor = { sub: 'actor' } as AccessTokenPayload;
const file = {
  buffer: Buffer.from('image'),
  mimetype: 'image/png',
} as Express.Multer.File;

describe('Walk-in booking transaction', () => {
  const db = {
    payment: { findUnique: jest.fn(), create: jest.fn() },
    reservation: { findUnique: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const reservations = {
    preparePaymentRequest: jest.fn(),
    createSnapshotReservation: jest.fn(),
  };
  const management = { findOne: jest.fn() };
  const confirmation = { evaluate: jest.fn() };
  const media = {
    uploadAuthenticatedImage: jest.fn(),
    deleteAuthenticatedImage: jest.fn(),
    createAuthenticatedImageUrl: jest.fn(),
  };
  const validator = { validate: jest.fn() };
  const audit = { record: jest.fn() };
  const accounts = {
    resolveForPayment: jest.fn().mockResolvedValue({
      receivingAccountId: null,
      receivingAccountSnapshot: null,
    }),
  };
  const logger = { error: jest.fn() };
  const service = new WalkInsService(
    db as unknown as PrismaService,
    reservations as unknown as ReservationsService,
    management as unknown as ReservationManagementService,
    confirmation as unknown as ReservationConfirmationService,
    media as unknown as MediaService,
    validator as unknown as ImageFileValidator,
    audit as unknown as AuditService,
    accounts as never,
    logger as unknown as PinoLogger,
  );
  let dto: CreateWalkInDto;
  beforeEach(() => {
    jest.resetAllMocks();
    accounts.resolveForPayment.mockResolvedValue({
      receivingAccountId: null,
      receivingAccountSnapshot: null,
    });
    jest.useFakeTimers().setSystemTime(new Date('2026-10-02T16:05:00Z'));
    dto = CreateWalkInDto.schema.parse({
      packageId: '582bfa67-6746-4fda-bc04-ae453ebdaec4',
      startDate: '2026-10-03',
      guestCount: '4',
      firstName: 'Ana',
      lastName: 'Guest',
      phone: '+639171234567',
      method: 'CASH',
      amount: '1200.00',
      quotedTotalAmount: '1200.00',
      idempotencyKey: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
    });
    db.payment.findUnique.mockResolvedValue(null);
    db.$transaction.mockImplementation(
      (operation: (tx: typeof db) => unknown) => operation(db),
    );
    reservations.preparePaymentRequest.mockResolvedValue({
      available: true,
      snapshot: {
        ...BOOKING_PAYMENT_REQUEST_EXAMPLE.booking,
        version: 3,
        contact: {
          ...BOOKING_PAYMENT_REQUEST_EXAMPLE.booking.contact,
          email: null,
        },
        policy: { fullPaymentRequired: true, dayTourDailyCapacity: 100 },
      },
    });
    reservations.createSnapshotReservation.mockResolvedValue({
      id: 'reservation',
    });
    confirmation.evaluate.mockResolvedValue({ state: 'CONFIRMED' });
    management.findOne.mockResolvedValue({
      id: 'reservation',
      bookingType: 'WALK_IN',
      status: 'CONFIRMED',
    });
    media.uploadAuthenticatedImage.mockResolvedValue({
      providerAssetId: 'private-asset',
      publicId: 'private-id',
      format: 'png',
      mimeType: 'image/png',
      width: 1,
      height: 1,
      sizeBytes: 5,
    });
  });
  afterEach(() => jest.useRealTimers());

  it('records exact full cash payment and creates a confirmed booking separately from check-in', async () => {
    await expect(service.create(actor, dto, undefined, {})).resolves.toEqual({
      id: 'reservation',
      bookingType: 'WALK_IN',
      status: 'CONFIRMED',
    });
    expect(reservations.preparePaymentRequest).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ paymentOption: 'FULL' }),
      undefined,
      { voucherAudience: 'STAFF' },
    );
    expect(reservations.createSnapshotReservation).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        contact: expect.objectContaining({ email: null }) as unknown,
      }),
      'WALK_IN',
      {},
    );
    expect(db.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        purpose: 'RESERVATION_INITIAL',
        method: 'CASH',
        externalReference: null,
        recordedByUserId: 'actor',
      }) as unknown,
    });
    expect(media.uploadAuthenticatedImage).not.toHaveBeenCalled();
  });

  it.each([undefined, file])(
    'accepts staff-verified online payment with optional evidence %p',
    async (evidence) => {
      dto = {
        ...dto,
        method: 'E_WALLET',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: 'TX-123',
      };
      accounts.resolveForPayment.mockResolvedValue({
        receivingAccountId: dto.paymentAccountId,
        receivingAccountSnapshot: {
          institution: 'Example Wallet',
          method: 'E_WALLET',
          accountName: 'Example Resort',
          accountNumber: 'EXAMPLE-ONLY',
        },
      });
      await service.create(actor, dto, evidence, {});
      const data = (
        db.payment.create.mock.calls[0] as [{ data: { evidence: unknown } }]
      )[0].data;
      expect(Boolean(data.evidence)).toBe(Boolean(evidence));
      expect(data).toMatchObject({
        receivingAccountId: dto.paymentAccountId,
        receivingAccountSnapshot: expect.objectContaining({
          method: 'E_WALLET',
        }) as unknown,
      });
      expect(media.uploadAuthenticatedImage).toHaveBeenCalledTimes(
        evidence ? 1 : 0,
      );
    },
  );

  it.each(['1199.00', '1201.00'])(
    'rejects incorrect full payment %s before recording money',
    async (amount) => {
      await expect(
        service.create(actor, { ...dto, amount }, undefined, {}),
      ).rejects.toThrow(ConflictException);
      expect(db.payment.create).not.toHaveBeenCalled();
    },
  );

  it.each(['2026-10-02', '2026-10-04'])(
    'rejects non-Manila-today arrival %s',
    async (startDate) => {
      await expect(
        service.create(actor, { ...dto, startDate }, undefined, {}),
      ).rejects.toThrow(BadRequestException);
      expect(db.$transaction).not.toHaveBeenCalled();
    },
  );

  it('rejects price changes and unavailable inventory without creating a booking', async () => {
    await expect(
      service.create(
        actor,
        { ...dto, quotedTotalAmount: '1300.00' },
        undefined,
        {},
      ),
    ).rejects.toThrow('price changed');
    reservations.preparePaymentRequest.mockResolvedValue({ available: false });
    await expect(service.create(actor, dto, undefined, {})).rejects.toThrow(
      'inventory is unavailable',
    );
    expect(reservations.createSnapshotReservation).not.toHaveBeenCalled();
  });

  it('cleans up uploaded evidence when confirmation fails within the transaction', async () => {
    confirmation.evaluate.mockResolvedValue({
      state: 'AWAITING_UNIT_ASSIGNMENT',
    });
    await expect(
      service.create(
        actor,
        { ...dto, method: 'CARD', externalReference: 'TX-123' },
        file,
        {},
      ),
    ).rejects.toThrow(ConflictException);
    expect(media.deleteAuthenticatedImage).toHaveBeenCalledWith('private-id');
    expect(management.findOne).not.toHaveBeenCalled();
  });

  it('returns a committed retry without another payment or upload, including after midnight', async () => {
    await service.create(actor, dto, undefined, {});
    const data = (
      db.payment.create.mock.calls[0] as [
        { data: { idempotencyFingerprint: string } },
      ]
    )[0].data;
    db.payment.findUnique.mockResolvedValue({
      reservationId: 'reservation',
      reservation: { bookingType: 'WALK_IN' },
      idempotencyFingerprint: data.idempotencyFingerprint,
    });
    jest.setSystemTime(new Date('2026-10-03T16:00:00Z'));
    await service.create(actor, dto, undefined, {});
    expect(db.payment.create).toHaveBeenCalledTimes(1);
    await expect(
      service.create(actor, { ...dto, guestCount: 5 }, undefined, {}),
    ).rejects.toThrow('Idempotency key');
  });

  it('rechecks a concurrent winner under the lock and cleans up the losing upload', async () => {
    const online = {
      ...dto,
      method: 'CARD' as const,
      externalReference: 'TX-123',
    };
    await service.create(actor, online, file, {});
    const data = (
      db.payment.create.mock.calls[0] as [
        { data: { idempotencyFingerprint: string } },
      ]
    )[0].data;
    db.payment.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      reservationId: 'reservation',
      reservation: { bookingType: 'WALK_IN' },
      idempotencyFingerprint: data.idempotencyFingerprint,
    });
    await service.create(actor, online, file, {});
    expect(db.payment.create).toHaveBeenCalledTimes(1);
    expect(media.deleteAuthenticatedImage).toHaveBeenCalledWith('private-id');
    db.payment.findUnique.mockResolvedValue({
      reservationId: 'reservation',
      reservation: { bookingType: 'WALK_IN' },
      idempotencyFingerprint: data.idempotencyFingerprint,
    });
    await expect(
      service.create(
        actor,
        online,
        { ...file, buffer: Buffer.from('different') },
        {},
      ),
    ).rejects.toThrow('Idempotency key');
  });

  it('preserves committed evidence when the transaction response is lost', async () => {
    db.$transaction.mockImplementationOnce(
      async (operation: (tx: typeof db) => unknown) => {
        await operation(db);
        const data = (
          db.payment.create.mock.calls[0] as [
            { data: { idempotencyFingerprint: string } },
          ]
        )[0].data;
        db.payment.findUnique.mockResolvedValue({
          reservationId: 'reservation',
          reservation: { bookingType: 'WALK_IN' },
          evidence: { publicId: 'private-id' },
          idempotencyFingerprint: data.idempotencyFingerprint,
        });
        throw new Error('transaction response lost');
      },
    );
    await expect(
      service.create(
        actor,
        { ...dto, method: 'CARD', externalReference: 'TX-123' },
        file,
        {},
      ),
    ).resolves.toEqual({
      id: 'reservation',
      bookingType: 'WALK_IN',
      status: 'CONFIRMED',
    });
    expect(media.deleteAuthenticatedImage).not.toHaveBeenCalled();
    expect(db.payment.create).toHaveBeenCalledTimes(1);
  });

  it('validates files before uploads and maps provider failures', async () => {
    validator.validate.mockImplementationOnce(() => {
      throw new BadRequestException('invalid image');
    });
    const online = {
      ...dto,
      method: 'CARD' as const,
      externalReference: 'TX-123',
    };
    await expect(service.create(actor, online, file, {})).rejects.toThrow(
      'invalid image',
    );
    expect(media.uploadAuthenticatedImage).not.toHaveBeenCalled();
    media.uploadAuthenticatedImage.mockRejectedValue(
      new MediaProviderError('upload'),
    );
    await expect(service.create(actor, online, file, {})).rejects.toThrow(
      BadGatewayException,
    );
  });

  it('returns only a temporary private evidence URL and handles missing evidence', async () => {
    db.reservation.findUnique.mockResolvedValue({
      bookingType: 'WALK_IN',
      payments: [{ evidence: { publicId: 'private-id', format: 'png' } }],
    });
    media.createAuthenticatedImageUrl.mockReturnValue(
      'https://private.example/evidence',
    );
    const response = await service.evidence('reservation');
    expect(response).toEqual({
      evidence: {
        url: 'https://private.example/evidence',
        expiresAt: '2026-10-02T16:10:00.000Z',
      },
    });
    expect(JSON.stringify(response)).not.toContain('private-id');
    db.reservation.findUnique.mockResolvedValue({
      bookingType: 'WALK_IN',
      payments: [],
    });
    await expect(service.evidence('reservation')).resolves.toEqual({
      evidence: null,
    });
  });
});

describe('Walk-in DTO', () => {
  const input = {
    packageId: '582bfa67-6746-4fda-bc04-ae453ebdaec4',
    startDate: '2026-10-03',
    guestCount: '4',
    firstName: 'Ana',
    lastName: 'Guest',
    phone: '+639171234567',
    method: 'CASH',
    amount: '1200.00',
    quotedTotalAmount: '1200.00',
    idempotencyKey: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
  };
  it('accepts no email and normalizes supplied email', () => {
    expect(CreateWalkInDto.schema.parse(input).email).toBeUndefined();
    expect(
      CreateWalkInDto.schema.parse({ ...input, email: 'ANA@example.com' })
        .email,
    ).toBe('ana@example.com');
  });
  it.each(['CARD', 'BANK_TRANSFER', 'E_WALLET', 'OTHER'])(
    'requires a reference for %s',
    (method) => {
      expect(
        CreateWalkInDto.schema.safeParse({ ...input, method }).success,
      ).toBe(false);
    },
  );
  it('rejects downpayment selection and invalid date ranges', () => {
    expect(
      CreateWalkInDto.schema.safeParse({
        ...input,
        paymentOption: 'DOWNPAYMENT',
      }).success,
    ).toBe(false);
    expect(
      CreateWalkInDto.schema.safeParse({ ...input, endDate: '2026-10-02' })
        .success,
    ).toBe(false);
  });
});
