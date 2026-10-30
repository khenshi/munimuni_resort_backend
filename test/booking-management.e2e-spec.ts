import { quoteBookingFee } from '../src/booking-management/booking-fees';
import { Prisma } from '../src/generated/prisma/client';
import {
  INestApplication,
  ServiceUnavailableException,
  ConflictException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { TokenService } from '../src/auth/services/token.service';
import { BookingManagementService } from '../src/booking-management/booking-management.service';
import { PAYMENT_SUBMISSION_EXAMPLE } from '../src/payments/payment-submissions.examples';
import { PaymentSubmissionsService } from '../src/payments/payment-submissions.service';

const id = 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  changeId = 'abcbdf84-93bf-4bf5-ae55-3aa21e4650b8',
  key = 'd629857b-f83f-4a26-83c4-8da9ca947dc2';
const managementToken = 'a'.repeat(64);
const payload = {
  sub: id,
  sid: key,
  type: 'access' as const,
  role: 'ADMIN',
  permissions: [
    'reservations:amend',
    'reservations:cancel',
    'reservations:review_requests',
  ],
  mustChangePassword: false,
};
const decision = {
  internalReason: 'External agreement recorded',
  guestMessage: 'Your booking was updated.',
  agreedRefundAmount: '0.00',
  idempotencyKey: key,
};
const response = {
  id: changeId,
  reservationId: id,
  kind: 'CANCELLATION',
  status: 'PENDING',
  source: 'GUEST',
  bookingVersion: 0,
  proposal: null,
  paymentOption: null,
  refundTiming: null,
  paymentRequiredAmount: null,
  paymentFullAmount: null,
  paymentDueAt: null,
  cutoffDays: 0,
  cutoffAt: null,
  approvedAt: null,
  guestReason: 'Plans changed',
  guestMessage: null,
  createdAt: '2026-10-04T00:00:00.000Z',
  decidedAt: null,
  settlement: null,
  internalReason: 'Private staff note',
  actorUserId: id,
};
describe('Booking management HTTP contracts', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  let staffToken: string;
  const service = {
    requestOtp: jest.fn(),
    feePolicy: jest.fn(),
    verifyOtp: jest.fn(),
    preview: jest.fn(),
    submit: jest.fn(),
    list: jest.fn(),
    findOne: jest.fn(),
    close: jest.fn(),
    hold: jest.fn(),
    apply: jest.fn(),
    dismissHold: jest.fn(),
    revisions: jest.fn(),
  };
  const paymentSubmissions = {
    submitForBookingChange: jest.fn(),
  };
  const sessions = { validate: jest.fn() };
  beforeAll(async () => {
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(BookingManagementService)
      .useValue(service)
      .overrideProvider(PaymentSubmissionsService)
      .useValue(paymentSubmissions)
      .overrideProvider(AuthSessionService)
      .useValue(sessions)
      .compile();
    app = fixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });
  beforeEach(async () => {
    jest.resetAllMocks();
    sessions.validate.mockResolvedValue(undefined);
    staffToken = await tokens.signAccessToken(payload);
    service.submit.mockResolvedValue(response);
    service.apply.mockResolvedValue({
      ...response,
      source: 'STAFF',
      status: 'APPROVED',
      internalReason: decision.internalReason,
      approvedByUserId: id,
    });
    service.close.mockResolvedValue({ ...response, status: 'WITHDRAWN' });
    service.feePolicy.mockResolvedValue({
      currency: 'PHP',
      bookingChangeFee: '200.00',
      bookingCancellationFee: '500.00',
      approvalRequired: true,
      internalReason: 'private',
    });
    service.preview.mockResolvedValue({
      previewToken: managementToken,
      expiresAt: '2030-01-01T00:00:00.000Z',
      bookingVersion: 0,
      kind: 'CANCELLATION',
      proposal: null,
      feeQuote: quoteBookingFee(
        'CANCELLATION',
        new Prisma.Decimal(0),
        new Prisma.Decimal(1000),
        new Prisma.Decimal(0),
      ),
      maximumRefund: '1000.00',
      balanceDue: '0.00',
      paymentOption: null,
      depositPercentage: null,
      requiredPayment: '0.00',
      paymentShortfall: '0.00',
      fullPaymentAmount: '0.00',
      acceptedPaymentAmounts: [],
      refundTimingOptions: [],
      refundTiming: null,
      submissionEligibility: {
        canSubmit: true,
        reason: 'OPEN',
        cutoffAt: null,
        serverNow: '2030-01-01T00:00:00.000Z',
      },
    });
    paymentSubmissions.submitForBookingChange.mockResolvedValue(
      PAYMENT_SUBMISSION_EXAMPLE,
    );
    service.list.mockResolvedValue({
      data: [response],
      page: 1,
      limit: 20,
      total: 1,
    });
    service.requestOtp.mockResolvedValue({
      message: 'If the booking is eligible, a code will be sent.',
    });
    service.verifyOtp.mockResolvedValue({
      managementToken,
      expiresAt: '2030-01-01T00:00:00.000Z',
    });
  });
  afterAll(async () => {
    await app.close();
  });
  it('discloses guest-safe rates only with management access', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/public/booking-management/fee-policy')
      .expect(401);
    const result = await request(app.getHttpServer())
      .get('/api/v1/public/booking-management/fee-policy')
      .set('Authorization', `Bearer ${managementToken}`)
      .expect(200);
    expect(result.body).toEqual({
      currency: 'PHP',
      bookingChangeFee: '200.00',
      bookingCancellationFee: '500.00',
      approvalRequired: true,
    });
    expect(service.feePolicy).toHaveBeenCalledWith(managementToken);
  });
  it('requires affirmative fee acknowledgement before accepting a new guest request', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/public/booking-management/requests')
      .set('Authorization', `Bearer ${managementToken}`)
      .send({
        previewToken: managementToken,
        reason: 'Plans changed',
        idempotencyKey: key,
      })
      .expect(400);
    expect(service.submit).not.toHaveBeenCalled();
  });
  it('normalizes OTP identity and returns generic 202 confirmation', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/public/booking-management/otp')
      .send({
        bookingReference: 'muni-a1b2c3d4e5f60708',
        email: 'Guest@Example.com',
      })
      .expect(202);
    expect(service.requestOtp).toHaveBeenCalledWith({
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      email: 'guest@example.com',
    });
  });
  it('preserves leading-zero OTPs and documents the scoped token response', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/public/booking-management/otp/verify')
      .send({
        bookingReference: 'MUNI-A1B2C3D4E5F60708',
        email: 'guest@example.com',
        otp: '012345',
      })
      .expect(200);
    expect((result.body as { managementToken: string }).managementToken).toBe(
      managementToken,
    );
    expect(service.verifyOtp).toHaveBeenCalledWith(
      expect.objectContaining({ otp: '012345' }),
    );
  });
  it.each([123456, '12345', '1234567'])(
    'rejects malformed OTP %s',
    async (otp) => {
      await request(app.getHttpServer())
        .post('/api/v1/public/booking-management/otp/verify')
        .send({
          bookingReference: 'MUNI-A1B2C3D4E5F60708',
          email: 'guest@example.com',
          otp,
        })
        .expect(400);
      expect(service.verifyOtp).not.toHaveBeenCalled();
    },
  );
  it('requires a management token for guest mutations', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/public/booking-management/requests')
      .send({
        previewToken: managementToken,
        acknowledgeFees: true,
        reason: 'Plans changed',
        idempotencyKey: key,
      })
      .expect(401);
    expect(service.submit).not.toHaveBeenCalled();
  });
  it('requires a management token for change payment proofs', async () => {
    await request(app.getHttpServer())
      .post(
        `/api/v1/public/booking-management/requests/${changeId}/payment-submissions`,
      )
      .field('amount', '300.00')
      .field('externalReference', 'GCASH-123')
      .attach('file', Buffer.from('proof'), 'proof.png')
      .expect(401);
    expect(paymentSubmissions.submitForBookingChange).not.toHaveBeenCalled();
  });
  it('validates change payment proof fields before calling the service', async () => {
    await request(app.getHttpServer())
      .post(
        `/api/v1/public/booking-management/requests/${changeId}/payment-submissions`,
      )
      .set('Authorization', `Bearer ${managementToken}`)
      .field('amount', '0.00')
      .field('externalReference', 'GCASH-123')
      .attach('file', Buffer.from('proof'), 'proof.png')
      .expect(400);
    expect(paymentSubmissions.submitForBookingChange).not.toHaveBeenCalled();
  });
  it('accepts a scoped change payment proof with multipart fields', async () => {
    await request(app.getHttpServer())
      .post(
        `/api/v1/public/booking-management/requests/${changeId}/payment-submissions`,
      )
      .set('Authorization', `Bearer ${managementToken}`)
      .field('amount', '600.00')
      .field('externalReference', 'GCASH-123')
      .attach('file', Buffer.from('proof'), 'proof.png')
      .expect(201);
    expect(paymentSubmissions.submitForBookingChange).toHaveBeenCalledWith(
      expect.objectContaining({ originalname: 'proof.png' }),
      changeId,
      managementToken,
      { amount: '600.00', externalReference: 'GCASH-123' },
      expect.objectContaining({ ipAddress: expect.any(String) as unknown }),
    );
  });
  it('submits a request and strips internal reasons and actor identifiers', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/public/booking-management/requests')
      .set('Authorization', `Bearer ${managementToken}`)
      .send({
        previewToken: managementToken,
        acknowledgeFees: true,
        reason: 'Plans changed',
        idempotencyKey: key,
      })
      .expect(201);
    expect(result.body).not.toHaveProperty('internalReason');
    expect(result.body).not.toHaveProperty('actorUserId');
    expect(service.submit).toHaveBeenCalledWith(
      managementToken,
      expect.objectContaining({ reason: 'Plans changed' }),
    );
  });
  it('rejects client attempts to submit effective prices or staff reasons', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/public/booking-management/requests')
      .set('Authorization', `Bearer ${managementToken}`)
      .send({
        previewToken: managementToken,
        acknowledgeFees: true,
        reason: 'Plans changed',
        idempotencyKey: key,
        totalAmount: '0.00',
        internalReason: 'Override',
      })
      .expect(400);
    expect(service.submit).not.toHaveBeenCalled();
  });
  it('withdraws a request under the guest booking scope', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/public/booking-management/requests/${changeId}/withdraw`)
      .set('Authorization', `Bearer ${managementToken}`)
      .expect(200);
    expect(service.close).toHaveBeenCalledWith(
      changeId,
      null,
      null,
      managementToken,
    );
  });
  it('validates request-list pagination and excludes guest-private staff history', async () => {
    const result = await request(app.getHttpServer())
      .get('/api/v1/public/booking-management/requests')
      .set('Authorization', `Bearer ${managementToken}`)
      .expect(200);
    expect(
      (result.body as { data: Record<string, unknown>[] }).data[0],
    ).not.toHaveProperty('internalReason');
    await request(app.getHttpServer())
      .get('/api/v1/public/booking-management/requests?limit=101')
      .set('Authorization', `Bearer ${managementToken}`)
      .expect(400);
  });
  it('requires dedicated authority instead of reservations:update alone', async () => {
    const token = await tokens.signAccessToken({
      ...payload,
      permissions: ['reservations:update'],
    });
    for (const action of ['amend', 'cancel'])
      await request(app.getHttpServer())
        .post(`/api/v1/reservations/${id}/${action}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ ...decision, previewToken: managementToken })
        .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/booking-change-requests')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(service.apply).not.toHaveBeenCalled();
  });
  it('requires a nonempty internal reason and guest-safe message for direct staff action', async () => {
    for (const field of ['internalReason', 'guestMessage'])
      await request(app.getHttpServer())
        .post(`/api/v1/reservations/${id}/cancel`)
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ ...decision, previewToken: managementToken, [field]: ' ' })
        .expect(400);
    expect(service.apply).not.toHaveBeenCalled();
  });
  it('passes the preview, agreed amount and authenticated actor to direct cancellation', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/cancel`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ ...decision, previewToken: managementToken })
      .expect(200);
    expect(service.apply).toHaveBeenCalledWith(
      id,
      null,
      { ...decision, previewToken: managementToken },
      payload.sub,
      'CANCELLATION',
    );
  });
  it('approves only through the review permission and preserves decimal amounts', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/booking-change-requests/${changeId}/approve`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ ...decision, agreedRefundAmount: '500.00' })
      .expect(200);
    expect(service.apply).toHaveBeenCalledWith(
      null,
      changeId,
      expect.objectContaining({ agreedRefundAmount: '500.00' }),
      payload.sub,
      undefined,
      payload.permissions,
    );
  });
  it('returns a 409 for competing or stale decisions', async () => {
    service.apply.mockRejectedValue(
      new ConflictException('Request is already resolved'),
    );
    await request(app.getHttpServer())
      .post(`/api/v1/booking-change-requests/${changeId}/approve`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send(decision)
      .expect(409);
  });
  it('does not allow legacy status cancellation without settlement and reason fields', async () => {
    const token = await tokens.signAccessToken({
      ...payload,
      permissions: [...payload.permissions, 'reservations:update'],
    });
    await request(app.getHttpServer())
      .patch(`/api/v1/reservations/${id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'CANCELLED' })
      .expect(400);
    expect(service.apply).not.toHaveBeenCalled();
  });
  it('returns 503 for disabled management', async () => {
    service.requestOtp.mockRejectedValue(
      new ServiceUnavailableException('Booking changes are disabled'),
    );
    await request(app.getHttpServer())
      .post('/api/v1/public/booking-management/otp')
      .send({
        bookingReference: 'MUNI-A1B2C3D4E5F60708',
        email: 'guest@example.com',
      })
      .expect(503);
  });
  it('exposes recovery, approvals, evidence and revision contracts in OpenAPI', () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().addBearerAuth().build(),
    );
    expect(
      doc.paths['/api/v1/public/booking-management/otp'].post?.responses,
    ).toHaveProperty('202');
    expect(
      doc.paths['/api/v1/booking-change-requests/{id}/approve'].post?.responses,
    ).toHaveProperty('409');
    expect(doc.paths['/api/v1/payment-refunds/{id}/evidence']).toBeDefined();
    expect(doc.paths['/api/v1/reservations/{id}/revisions']).toBeDefined();
  });
  it('checks preview authority by action and permits cancellation-only staff', async () => {
    const cancelToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['reservations:cancel'],
    });
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/change-preview`)
      .set('Authorization', `Bearer ${cancelToken}`)
      .send({ kind: 'CANCELLATION' })
      .expect(200);
    const readToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['reservations:read'],
    });
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/change-preview`)
      .set('Authorization', `Bearer ${readToken}`)
      .send({ kind: 'CANCELLATION' })
      .expect(403);
  });
});
