import type { PaymentAccountsService } from '../settings/payment-accounts.service';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentSubmissionReviewService } from './payment-submission-review.service';

const submissionId = '24fd28c6-cb3f-42f3-a5cc-40a565d139b2';
const reservationId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const reviewerId = '602b9dcb-eb45-44ac-97c7-f124abc22799';
const reviewRecord = {
  id: submissionId,
  reservationId,
  bookingChangeId: null,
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
  },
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
  const accounts = { resolveForApproval: jest.fn() };
  const bookingChanges = {
    finalizePaymentGatedAmendment: jest.fn(),
    rejectPaymentGatedAmendment: jest.fn(),
  };
  const service = new PaymentSubmissionReviewService(
    database as unknown as PrismaService,
    media as unknown as MediaService,
    audit as unknown as AuditService,
    accounts as unknown as PaymentAccountsService,
    undefined,
    bookingChanges as never,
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
    accounts.resolveForApproval.mockResolvedValue(classification);
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
    media.createAuthenticatedImageUrl.mockReturnValue(
      'https://signed.example/proof',
    );
  });

  it('lists submissions without loading reservation financial histories', async () => {
    database.$transaction.mockResolvedValue([[reviewRecord], 1]);

    const result = await service.findAll({
      status: 'PENDING',
      page: 1,
      limit: 1,
    });

    expect(result.pagination.total).toBe(1);
    expect(database.$transaction).toHaveBeenCalledWith(expect.any(Array), {
      timeout: 10_000,
    });
    const calls = database.paymentSubmission.findMany.mock
      .calls as unknown as Array<
      [{ select: { reservation: { select: Record<string, unknown> } } }]
    >;
    const args = calls[0]?.[0];
    if (!args) throw new Error('Expected payment submission query');
    expect(args.select.reservation.select).not.toHaveProperty(
      'additionalCharges',
    );
    expect(args.select.reservation.select).not.toHaveProperty(
      'financialAdjustments',
    );
    expect(args.select.reservation.select).not.toHaveProperty('settlements');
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
          status: 'CONFIRMED',
          totalAmount: new Prisma.Decimal('1200.00'),
          payments: [],
        },
      })
      .mockResolvedValueOnce(reviewRecord);
    database.payment.create.mockResolvedValue({
      id: reviewRecord.paymentId,
      reference: 'PAY-A1B2C3D4E5F60708',
    });

    const result = await service.approve(actor, submissionId, approval, {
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
    expect(result.paymentId).toBe(reviewRecord.paymentId);
  });

  it('approves a change-owned payment and finalizes the held amendment', async () => {
    const paymentAmount = new Prisma.Decimal('300.00');
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({
        id: submissionId,
        reservationId,
        bookingChangeId: 'a1fca7a8-c7ed-46cf-bd4c-0e0b45f0c1e5',
        amount: paymentAmount,
        method: null,
        externalReference: 'GCASH-CHANGE',
        status: 'PENDING',
        evidence: { id: 'evidence-id' },
        submittedAt: new Date('2026-08-28T10:00:00.000Z'),
        paymentId: null,
        bookingChange: {
          id: 'a1fca7a8-c7ed-46cf-bd4c-0e0b45f0c1e5',
          status: 'AWAITING_PAYMENT',
          paymentRequiredAmount: paymentAmount,
          paymentFullAmount: paymentAmount,
          paymentDueAt: new Date(Date.now() + 3_600_000),
        },
        reservation: {
          status: 'CONFIRMED',
          totalAmount: new Prisma.Decimal('1000.00'),
          payments: [],
        },
      })
      .mockResolvedValueOnce(reviewRecord);
    database.payment.create.mockResolvedValue({
      id: reviewRecord.paymentId,
      reference: 'PAY-CHANGE-123',
    });

    await service.approve(actor, submissionId, approval, {});

    expect(bookingChanges.finalizePaymentGatedAmendment).toHaveBeenCalledWith(
      database,
      'a1fca7a8-c7ed-46cf-bd4c-0e0b45f0c1e5',
      reviewerId,
      reviewRecord.paymentId,
      paymentAmount,
    );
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

  it('rejects a change-owned payment and releases the held amendment', async () => {
    const changeId = 'a1fca7a8-c7ed-46cf-bd4c-0e0b45f0c1e5';
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({
        status: 'PENDING',
        reservationId,
        bookingChangeId: changeId,
      })
      .mockResolvedValueOnce({
        ...reviewRecord,
        status: 'REJECTED',
        paymentId: null,
        rejectionReason: 'Reference does not match',
      });

    await service.reject(
      actor,
      submissionId,
      { reason: 'Reference does not match' },
      {},
    );

    expect(bookingChanges.rejectPaymentGatedAmendment).toHaveBeenCalledWith(
      database,
      changeId,
      reviewerId,
      'Reference does not match',
    );
  });
  it('rejects approval with missing evidence before creating a payment', async () => {
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({ status: 'PENDING', evidence: null });
    await expect(
      service.approve(actor, submissionId, approval, {}),
    ).rejects.toThrow('evidence is missing');
    expect(database.payment.create).not.toHaveBeenCalled();
    expect(database.paymentEvidence.update).not.toHaveBeenCalled();
  });
  it('rejects an inactive account before creating a balance payment', async () => {
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({
        status: 'PENDING',
        reservationId,
        evidence: { id: 'proof' },
        purpose: 'RESERVATION_BALANCE',
        method: null,
        amount: new Prisma.Decimal('1200.00'),
        reservation: {
          status: 'CONFIRMED',
          totalAmount: new Prisma.Decimal('1200.00'),
          payments: [],
        },
      });
    accounts.resolveForApproval.mockRejectedValueOnce(
      new Error('Receiving account is inactive'),
    );
    await expect(
      service.approve(actor, submissionId, approval, {}),
    ).rejects.toThrow('inactive');
    expect(database.payment.create).not.toHaveBeenCalled();
    expect(database.paymentSubmission.update).not.toHaveBeenCalled();
  });

  it('rechecks the entire balance for an unclassified submission at approval', async () => {
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({
        status: 'PENDING',
        evidence: { id: 'proof' },
        purpose: 'RESERVATION_BALANCE',
        method: null,
        amount: new Prisma.Decimal('600.00'),
        reservation: {
          status: 'CONFIRMED',
          totalAmount: new Prisma.Decimal('1200.00'),
          payments: [],
        },
      });
    await expect(
      service.approve(actor, submissionId, approval, {}),
    ).rejects.toThrow('entire outstanding balance');
    expect(database.payment.create).not.toHaveBeenCalled();
  });

  it('retries an approved balance payment after account deactivation without creating money', async () => {
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({
        status: 'APPROVED',
        payment: { receivingAccountId: accountId },
      })
      .mockResolvedValueOnce({ ...reviewRecord, payment: classification });
    await expect(
      service.approve(actor, submissionId, approval, {}),
    ).resolves.toMatchObject({ receivingAccountId: accountId });
    expect(accounts.resolveForApproval).not.toHaveBeenCalled();
    expect(database.payment.create).not.toHaveBeenCalled();
  });

  it('rejects an attempt to change an approved balance payment classification', async () => {
    database.paymentSubmission.findUnique
      .mockResolvedValueOnce({ reservationId })
      .mockResolvedValueOnce({
        status: 'APPROVED',
        payment: { receivingAccountId: accountId },
      });
    await expect(
      service.approve(
        actor,
        submissionId,
        { paymentAccountId: 'c988deee-f15f-43d7-857c-345f6e2015b4' },
        {},
      ),
    ).rejects.toThrow('classification cannot be changed');
    expect(accounts.resolveForApproval).not.toHaveBeenCalled();
    expect(database.payment.create).not.toHaveBeenCalled();
  });
});
