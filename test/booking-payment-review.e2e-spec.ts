import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { BookingPaymentRequestReviewService } from '../src/payments/booking-payment-request-review.service';
import {
  BOOKING_PAYMENT_APPROVED_EXAMPLE,
  BOOKING_PAYMENT_REJECTED_EXAMPLE,
  BOOKING_PAYMENT_RECONCILIATION_REVIEW_EXAMPLE,
  BOOKING_PAYMENT_REVIEW_EXAMPLE,
  BOOKING_PAYMENT_REVIEW_QUEUE_EXAMPLE,
} from '../src/payments/booking-payment-request-review.examples';
import { PUBLIC_RESERVATION_EXAMPLE } from '../src/reservations/reservations.examples';
import { ReservationsService } from '../src/reservations/reservations.service';

describe('Booking payment review routes (e2e)', () => {
  let app: INestApplication<App>;
  let reviewToken: string;
  let frontDeskToken: string;
  const reviews = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    approve: jest.fn(),
    reject: jest.fn(),
  };
  const reservations = { lookupPublic: jest.fn() };
  const id = BOOKING_PAYMENT_REVIEW_EXAMPLE.id;

  beforeAll(async () => {
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(BookingPaymentRequestReviewService)
      .useValue(reviews)
      .overrideProvider(ReservationsService)
      .useValue(reservations)
      .compile();
    app = fixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();
    const tokens = app.get(TokenService);
    const payload = {
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access' as const,
      mustChangePassword: false,
    };
    reviewToken = await tokens.signAccessToken({
      ...payload,
      role: 'ADMIN',
      permissions: ['payments:review'],
    });
    frontDeskToken = await tokens.signAccessToken({
      ...payload,
      role: 'FRONT_DESK',
      permissions: ['reservations:create', 'payments:create', 'payments:read'],
    });
  });
  beforeEach(() => {
    jest.clearAllMocks();
    reviews.findAll.mockResolvedValue(BOOKING_PAYMENT_REVIEW_QUEUE_EXAMPLE);
    reviews.findOne.mockResolvedValue(BOOKING_PAYMENT_REVIEW_EXAMPLE);
    reviews.approve.mockResolvedValue(BOOKING_PAYMENT_APPROVED_EXAMPLE);
    reviews.reject.mockResolvedValue(BOOKING_PAYMENT_REJECTED_EXAMPLE);
  });

  it('protects queue, detail, and both mutations with review authority', async () => {
    const operations = [
      ['get', '/api/v1/booking-payment-requests'],
      ['get', `/api/v1/booking-payment-requests/${id}`],
      ['post', `/api/v1/booking-payment-requests/${id}/approve`],
      ['post', `/api/v1/booking-payment-requests/${id}/reject`],
    ] as const;
    for (const [method, path] of operations) {
      await request(app.getHttpServer())[method](path).expect(401);
      await request(app.getHttpServer())
        [method](path)
        .set('Authorization', `Bearer ${frontDeskToken}`)
        .expect(403);
    }
    expect(reviews.approve).not.toHaveBeenCalled();
    expect(reviews.reject).not.toHaveBeenCalled();
  });

  it('validates and filters pending/reconciliation queues with pagination', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/booking-payment-requests?status=INVALID')
      .set('Authorization', `Bearer ${reviewToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/booking-payment-requests')
      .set('Authorization', `Bearer ${reviewToken}`)
      .expect(200)
      .expect(BOOKING_PAYMENT_REVIEW_QUEUE_EXAMPLE);
    reviews.findAll.mockResolvedValue({
      ...BOOKING_PAYMENT_REVIEW_QUEUE_EXAMPLE,
      data: [BOOKING_PAYMENT_RECONCILIATION_REVIEW_EXAMPLE],
    });
    await request(app.getHttpServer())
      .get(
        '/api/v1/booking-payment-requests?status=REQUIRES_RECONCILIATION&page=2&limit=10',
      )
      .set('Authorization', `Bearer ${reviewToken}`)
      .expect(200);
    expect(reviews.findAll).toHaveBeenLastCalledWith({
      status: 'REQUIRES_RECONCILIATION',
      page: 2,
      limit: 10,
    });
  });

  it('returns reviewed booking/payment links and strips provider fields', async () => {
    reviews.approve.mockResolvedValue({
      ...BOOKING_PAYMENT_APPROVED_EXAMPLE,
      proofPublicId: 'private-proof-id',
      idempotencyFingerprint: 'private-fingerprint',
    });
    await request(app.getHttpServer())
      .post(`/api/v1/booking-payment-requests/${id}/approve`)
      .set('Authorization', `Bearer ${reviewToken}`)
      .send({ paymentAccountId: '6f4341e9-66bf-4e6a-b49f-579c2d4d0368' })
      .expect(200)
      .expect(BOOKING_PAYMENT_APPROVED_EXAMPLE);
    expect(reviews.approve).toHaveBeenCalledWith(
      expect.objectContaining({ permissions: ['payments:review'] }),
      id,
      { paymentAccountId: '6f4341e9-66bf-4e6a-b49f-579c2d4d0368' },
      expect.any(Object),
    );
  });

  it.each([{}, { paymentAccountId: 'invalid' }])(
    'requires receiving account classification before approval: %j',
    async (body) => {
      await request(app.getHttpServer())
        .post(`/api/v1/booking-payment-requests/${id}/approve`)
        .set('Authorization', `Bearer ${reviewToken}`)
        .send(body)
        .expect(400);
      expect(reviews.approve).not.toHaveBeenCalled();
    },
  );

  it('requires a nonempty trimmed rejection reason and UUID identifier', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/booking-payment-requests/${id}/reject`)
      .set('Authorization', `Bearer ${reviewToken}`)
      .send({ reason: ' ' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/booking-payment-requests/invalid/approve')
      .set('Authorization', `Bearer ${reviewToken}`)
      .expect(400);
    expect(reviews.reject).not.toHaveBeenCalled();
    expect(reviews.approve).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post(`/api/v1/booking-payment-requests/${id}/reject`)
      .set('Authorization', `Bearer ${reviewToken}`)
      .send({ reason: ' Invalid transfer ' })
      .expect(200)
      .expect(BOOKING_PAYMENT_REJECTED_EXAMPLE);
    expect(reviews.reject).toHaveBeenCalledWith(
      expect.any(Object),
      id,
      { reason: 'Invalid transfer' },
      expect.any(Object),
    );
  });

  it('preserves paid booking lookup serialization with a null payment deadline', async () => {
    const response = {
      ...PUBLIC_RESERVATION_EXAMPLE,
      status: 'CONFIRMED',
      deposit: {
        ...PUBLIC_RESERVATION_EXAMPLE.deposit,
        percentage: 100,
        requiredAmount: PUBLIC_RESERVATION_EXAMPLE.pricing.totalAmount,
        paymentDeadline: null,
        satisfied: true,
      },
    };
    reservations.lookupPublic.mockResolvedValue(response);
    await request(app.getHttpServer())
      .post('/api/v1/public/reservations/lookup')
      .send({
        bookingReference: PUBLIC_RESERVATION_EXAMPLE.bookingReference,
        email: 'maria@example.com',
      })
      .expect(200)
      .expect(response);
  });

  it('documents staff review errors and approval/rejection examples', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Test API').build(),
    );
    const approve =
      document.paths['/api/v1/booking-payment-requests/{id}/approve']?.post;
    const reject =
      document.paths['/api/v1/booking-payment-requests/{id}/reject']?.post;
    expect(approve?.security).toEqual([{ bearer: [] }]);
    expect(approve?.responses['200']).toMatchObject({
      content: {
        'application/json': {
          examples: { success: { value: BOOKING_PAYMENT_APPROVED_EXAMPLE } },
        },
      },
    });
    expect(reject?.responses['200']).toMatchObject({
      content: {
        'application/json': {
          examples: { success: { value: BOOKING_PAYMENT_REJECTED_EXAMPLE } },
        },
      },
    });
    for (const code of ['400', '401', '403', '404', '409', '429', '502'])
      expect(approve?.responses[code]).toBeDefined();
  });

  afterAll(async () => app.close());
});
