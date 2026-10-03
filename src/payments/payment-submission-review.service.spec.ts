import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentSubmissionReviewService } from './payment-submission-review.service';
import { ReservationConfirmationService } from '../reservations/reservation-confirmation.service';

const submissionId = '24fd28c6-cb3f-42f3-a5cc-40a565d139b2';
const reservationId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const reviewerId = '602b9dcb-eb45-44ac-97c7-f124abc22799';
const reviewRecord = {
  id: submissionId,
  reservationId,
  amount: new Prisma.Decimal('600.00'),
  method: 'E_WALLET',
  externalReference: 'GCASH-123',
  evidence: { publicId: 'private-proof-id', format: 'jpg' },
  status: 'APPROVED',
  submittedAt: new Date('2026-08-28T10:00:00.000Z'),
  reviewedAt: new Date('2026-08-28T10:05:00.000Z'),
  rejectionReason: null,
  paymentId: '7aa3c7f0-a75e-4e53-bd35-c4d45aa7b62a',
  reviewedBy: {
    id: reviewerId,
    firstName: 'Ana',
    lastName: 'Reyes',
    email: 'ana@example.com',
  },
  reservation: {
    id: reservationId,
    bookingReference: 'MUNI-A1B2C3D4E5F60708',
    contactFirstName: 'Maria',
    contactLastName: 'Santos',
    contactEmail: 'maria@example.com',
    totalAmount: new Prisma.Decimal('1200.00'),
    requiredDepositAmount: new Prisma.Decimal('600.00'),
    paymentDeadline: new Date('2026-08-29T10:00:00.000Z'),
  },
};

describe('PaymentSubmissionReviewService', () => {
  const database = {
    paymentSubmission: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    payment: { create: jest.fn() },
    paymentEvidence: { update: jest.fn() },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const media = { createAuthenticatedImageUrl: jest.fn() };
  const audit = { record: jest.fn() };
  const confirmation = { evaluate: jest.fn() };
  const service = new PaymentSubmissionReviewService(
    database as unknown as PrismaService,
    media as unknown as MediaService,
    audit as unknown as AuditService,
    confirmation as unknown as ReservationConfirmationService,
  );
  const actor = {
    sub: reviewerId,
    sid: 'session',
    type: 'access' as const,
    role: 'ADMIN',
    permissions: ['payments:review'],
    mustChangePassword: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    confirmation.evaluate.mockResolvedValue({ state: 'CONFIRMED' });
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
    media.createAuthenticatedImageUrl.mockReturnValue(
      'https://signed.example/proof',
    );
  });

  it('atomically approves a pending claim and creates one verified payment', async () => {
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({
        id: submissionId,
        reservationId,
        amount: new Prisma.Decimal('600.00'),
        method: 'E_WALLET',
        externalReference: 'GCASH-123',
        status: 'PENDING',
        evidence: { id: 'evidence-id' },
        submittedAt: new Date('2026-08-28T10:00:00.000Z'),
        paymentId: null,
        reservation: {
          status: 'PENDING',
          totalAmount: new Prisma.Decimal('1200.00'),
          payments: [],
        },
      })
      .mockResolvedValueOnce(reviewRecord);
    database.payment.create.mockResolvedValue({
      id: reviewRecord.paymentId,
      reference: 'PAY-A1B2C3D4E5F60708',
    });

    const result = await service.approve(actor, submissionId, {
      ipAddress: '127.0.0.1',
    });

    expect(database.$queryRaw).toHaveBeenCalled();
    expect(database.paymentEvidence.update).toHaveBeenCalledWith({
      where: { paymentSubmissionId: submissionId },
      data: { paymentId: reviewRecord.paymentId },
    });
    const paymentCreateCalls = database.payment.create.mock
      .calls as unknown as Array<
      [
        {
          data: {
            reservationId: string;
            amount: Prisma.Decimal;
            recordedByUserId: string;
          };
        },
      ]
    >;
    const paymentCreate = paymentCreateCalls[0]?.[0];
    expect(paymentCreate.data).toEqual(
      expect.objectContaining({
        reservationId,
        amount: new Prisma.Decimal('600.00'),
        recordedByUserId: reviewerId,
      }),
    );
    const updateCalls = database.paymentSubmission.update.mock
      .calls as unknown as Array<
      [{ data: { status: string; paymentId: string } }]
    >;
    const approvalUpdate = updateCalls[0]?.[0];
    expect(approvalUpdate.data).toEqual(
      expect.objectContaining({
        status: 'APPROVED',
        paymentId: reviewRecord.paymentId,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'payment_submission.approved' }),
      database,
    );
    expect(confirmation.evaluate).toHaveBeenCalledWith(
      database,
      reservationId,
      actor,
      { ipAddress: '127.0.0.1' },
    );
    expect(result.paymentId).toBe(reviewRecord.paymentId);
  });

  it('rejects an already reviewed submission without creating money', async () => {
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({
        status: 'APPROVED',
        reservationId,
      });

    await expect(
      service.reject(actor, submissionId, { reason: 'Unreadable proof' }, {}),
    ).rejects.toThrow('already reviewed');
    expect(database.payment.create).not.toHaveBeenCalled();
    expect(database.paymentSubmission.update).not.toHaveBeenCalled();
  });

  it('rejects a pending claim without creating a payment', async () => {
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({ status: 'PENDING', reservationId })
      .mockResolvedValueOnce({
        ...reviewRecord,
        status: 'REJECTED',
        paymentId: null,
        rejectionReason: 'Reference does not match',
      });

    const result = await service.reject(
      actor,
      submissionId,
      { reason: 'Reference does not match' },
      {},
    );

    expect(database.payment.create).not.toHaveBeenCalled();
    const updateCalls = database.paymentSubmission.update.mock
      .calls as unknown as Array<[{ data: { status: string } }]>;
    const rejectionUpdate = updateCalls[0]?.[0];
    expect(rejectionUpdate.data.status).toBe('REJECTED');
    expect(result.status).toBe('REJECTED');
    expect(database.paymentEvidence.update).not.toHaveBeenCalled();
  });
  it('rejects approval with missing evidence before creating a payment', async () => {
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({ status: 'PENDING', evidence: null });
    await expect(service.approve(actor, submissionId, {})).rejects.toThrow(
      'evidence is missing',
    );
    expect(database.payment.create).not.toHaveBeenCalled();
    expect(database.paymentEvidence.update).not.toHaveBeenCalled();
  });
});
