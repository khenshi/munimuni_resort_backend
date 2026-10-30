import { createHash } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentSubmissionsService } from './payment-submissions.service';

const reservationId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const submissionRecord = {
  id: '24fd28c6-cb3f-42f3-a5cc-40a565d139b2',
  reservationId,
  bookingChangeId: null,
  amount: new Prisma.Decimal('1200.00'),
  method: null,
  externalReference: 'GCASH-123',
  evidence: { publicId: 'private-proof-id', format: 'jpg' },
  status: 'PENDING',
  submittedAt: new Date('2026-08-28T10:00:00.000Z'),
  reviewedAt: null,
  rejectionReason: null,
  idempotencyFingerprint: null,
};

describe('PaymentSubmissionsService', () => {
  const database = {
    reservation: { findFirst: jest.fn(), findUnique: jest.fn() },
    bookingChange: { findUnique: jest.fn() },
    paymentSubmission: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
    },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const media = {
    uploadAuthenticatedImage: jest.fn(),
    deleteAuthenticatedImage: jest.fn(),
    createAuthenticatedImageUrl: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const logger = { error: jest.fn() };
  const bookingChanges = { authorize: jest.fn() };
  const service = new PaymentSubmissionsService(
    database as unknown as PrismaService,
    media as unknown as MediaService,
    audit as unknown as AuditService,
    logger as never,
    undefined,
    bookingChanges as never,
  );
  const file = { buffer: Buffer.from('proof') } as Express.Multer.File;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-08-28T12:00:00.000Z') });
    jest.resetAllMocks();
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
    database.reservation.findFirst.mockResolvedValue({
      id: reservationId,
      status: 'CONFIRMED',
    });
    database.reservation.findUnique.mockResolvedValue({
      id: reservationId,
      status: 'CONFIRMED',
      totalAmount: new Prisma.Decimal('1200.00'),
      payments: [],
      paymentSubmissions: [],
    });
    bookingChanges.authorize.mockResolvedValue({ id: reservationId });
    database.bookingChange.findUnique.mockResolvedValue({
      id: 'a1fca7a8-c7ed-46cf-bd4c-0e0b45f0c1e5',
      reservationId,
      status: 'AWAITING_PAYMENT',
      paymentRequiredAmount: new Prisma.Decimal('300.00'),
      paymentFullAmount: new Prisma.Decimal('300.00'),
      paymentDueAt: new Date('2026-08-28T13:00:00.000Z'),
    });
    database.paymentSubmission.create.mockResolvedValue(submissionRecord);
    media.uploadAuthenticatedImage.mockResolvedValue({
      providerAssetId: 'asset-id',
      publicId: 'private-proof-id',
      secureUrl: 'https://not-public.example/proof',
      format: 'jpg',
      mimeType: 'image/jpeg',
      width: 800,
      height: 600,
      sizeBytes: 1000,
    });
    media.createAuthenticatedImageUrl.mockReturnValue(
      'https://signed.example/proof',
    );
  });

  afterEach(() => jest.useRealTimers());

  it('stores an authenticated proof separately from verified payments', async () => {
    const result = await service.submit(
      file,
      {
        bookingReference: 'MUNI-A1B2C3D4E5F60708',
        email: 'maria@example.com',
        amount: '1200.00',
        externalReference: 'GCASH-123',
      },
      { ipAddress: '127.0.0.1' },
    );

    expect(media.uploadAuthenticatedImage).toHaveBeenCalled();
    expect(database.paymentSubmission.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          evidence: {
            create: {
              providerAssetId: 'asset-id',
              publicId: 'private-proof-id',
              format: 'jpg',
              mimeType: 'image/jpeg',
              width: 800,
              height: 600,
              sizeBytes: 1000,
            },
          },
        }) as unknown,
      }),
    );
    expect(result.proof.url).toBe('https://signed.example/proof');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'payment_submission.created' }),
      database,
    );
  });

  it('stores a change-owned proof only for an accepted payment amount', async () => {
    await service.submitForBookingChange(
      file,
      'a1fca7a8-c7ed-46cf-bd4c-0e0b45f0c1e5',
      'b'.repeat(64),
      { amount: '300.00', externalReference: 'GCASH-CHANGE' },
      { ipAddress: '127.0.0.1' },
    );

    expect(database.paymentSubmission.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          bookingChangeId: 'a1fca7a8-c7ed-46cf-bd4c-0e0b45f0c1e5',
          amount: new Prisma.Decimal('300.00'),
        }) as unknown,
      }),
    );
  });

  it('rejects an online proof that does not settle the entire outstanding balance', async () => {
    await expect(
      service.submit(
        file,
        {
          bookingReference: 'MUNI-A1B2C3D4E5F60708',
          email: 'maria@example.com',
          amount: '600.00',
          externalReference: 'GCASH-PARTIAL',
        },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(database.paymentSubmission.create).not.toHaveBeenCalled();
    expect(media.deleteAuthenticatedImage).toHaveBeenCalledWith(
      'private-proof-id',
    );
  });

  it('cleans up uploaded evidence if persistence fails', async () => {
    database.paymentSubmission.create.mockRejectedValueOnce(
      new Error('persistence failed'),
    );
    await expect(
      service.submit(
        file,
        {
          bookingReference: 'MUNI-A1B2C3D4E5F60708',
          email: 'maria@example.com',
          amount: '1200.00',
          externalReference: 'TX-123',
        },
        {},
      ),
    ).rejects.toThrow('persistence failed');
    expect(media.deleteAuthenticatedImage).toHaveBeenCalledWith(
      'private-proof-id',
    );
  });
  it('accepts a legacy retry after approval and departure without trusting a guest method', async () => {
    const dto = {
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      email: 'maria@example.com',
      amount: '1200.00',
      externalReference: 'GCASH-123',
      idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
    };
    const legacyHash = createHash('sha256')
      .update(
        JSON.stringify({
          amount: dto.amount,
          method: 'E_WALLET',
          externalReference: dto.externalReference,
          proofHash: createHash('sha256').update(file.buffer).digest('hex'),
        }),
      )
      .digest('hex');
    database.reservation.findFirst.mockResolvedValue({
      id: reservationId,
      status: 'CHECKED_OUT',
    });
    database.paymentSubmission.findUnique.mockResolvedValue({
      ...submissionRecord,
      status: 'APPROVED',
      method: 'BANK_TRANSFER',
      idempotencyFingerprint: legacyHash,
    });
    await expect(service.submit(file, dto, {})).resolves.toMatchObject({
      status: 'APPROVED',
      method: 'BANK_TRANSFER',
    });
    expect(media.uploadAuthenticatedImage).not.toHaveBeenCalled();
    expect(database.paymentSubmission.create).not.toHaveBeenCalled();
    await expect(
      service.submit(file, { ...dto, externalReference: 'DIFFERENT' }, {}),
    ).rejects.toThrow('different payment submission');
  });

  it('reuses an identical submission found under the reservation lock and removes its redundant upload', async () => {
    const dto = {
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      email: 'maria@example.com',
      amount: '1200.00',
      externalReference: 'GCASH-123',
      idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
    };
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          amount: dto.amount,
          method: null,
          externalReference: dto.externalReference,
          proofHash: createHash('sha256').update(file.buffer).digest('hex'),
        }),
      )
      .digest('hex');
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...submissionRecord,
        idempotencyFingerprint: fingerprint,
      });
    await expect(service.submit(file, dto, {})).resolves.toMatchObject({
      id: submissionRecord.id,
    });
    expect(database.paymentSubmission.create).not.toHaveBeenCalled();
    expect(media.deleteAuthenticatedImage).toHaveBeenCalledWith(
      'private-proof-id',
    );
  });

  it('preserves committed proof when response signing fails after submission', async () => {
    media.createAuthenticatedImageUrl.mockImplementationOnce(() => {
      throw new Error('Signing unavailable');
    });
    await expect(
      service.submit(
        file,
        {
          bookingReference: 'MUNI-A1B2C3D4E5F60708',
          email: 'maria@example.com',
          amount: '1200.00',
          externalReference: 'GCASH-123',
        },
        {},
      ),
    ).rejects.toThrow('Signing unavailable');
    expect(database.paymentSubmission.create).toHaveBeenCalledTimes(1);
    expect(media.deleteAuthenticatedImage).not.toHaveBeenCalled();
  });
});
