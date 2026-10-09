import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import {
  PAYMENT_SUBMISSION_QUEUE_EXAMPLE,
  PAYMENT_SUBMISSION_REVIEW_EXAMPLE,
} from '../src/payments/payment-submission-review.examples';
import { PaymentSubmissionReviewService } from '../src/payments/payment-submission-review.service';

describe('Payment submission review routes (e2e)', () => {
  let app: INestApplication<App>;
  let reviewToken: string;
  let missingPermissionToken: string;
  const reviews = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    approve: jest.fn(),
    reject: jest.fn(),
  };
  const id = PAYMENT_SUBMISSION_REVIEW_EXAMPLE.id;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(PaymentSubmissionReviewService)
      .useValue(reviews)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();

    const tokens = app.get(TokenService);
    const payload = {
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access' as const,
      role: 'ADMIN',
      mustChangePassword: false,
    };
    reviewToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['payments:review'],
    });
    missingPermissionToken = await tokens.signAccessToken({
      ...payload,
      permissions: [],
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    reviews.findAll.mockResolvedValue(PAYMENT_SUBMISSION_QUEUE_EXAMPLE);
    reviews.findOne.mockResolvedValue(PAYMENT_SUBMISSION_REVIEW_EXAMPLE);
    reviews.approve.mockResolvedValue({
      ...PAYMENT_SUBMISSION_REVIEW_EXAMPLE,
      status: 'APPROVED',
      paymentId: '7aa3c7f0-a75e-4e53-bd35-c4d45aa7b62a',
    });
    reviews.reject.mockResolvedValue({
      ...PAYMENT_SUBMISSION_REVIEW_EXAMPLE,
      status: 'REJECTED',
      rejectionReason: 'Reference does not match',
    });
  });

  it('requires authentication and review permission', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/payment-submissions')
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/payment-submissions')
      .set('Authorization', `Bearer ${missingPermissionToken}`)
      .expect(403);
  });

  it('lists and validates the review queue', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/payment-submissions?status=INVALID')
      .set('Authorization', `Bearer ${reviewToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/payment-submissions?status=PENDING&page=1&limit=20')
      .set('Authorization', `Bearer ${reviewToken}`)
      .expect(200)
      .expect(PAYMENT_SUBMISSION_QUEUE_EXAMPLE);
  });

  it.each([{}, { paymentAccountId: 'invalid' }])(
    'requires a receiving account for approval: %j',
    async (body) => {
      await request(app.getHttpServer())
        .post(`/api/v1/payment-submissions/${id}/approve`)
        .set('Authorization', `Bearer ${reviewToken}`)
        .send(body)
        .expect(400);
      expect(reviews.approve).not.toHaveBeenCalled();
    },
  );

  it('approves or rejects through explicit review actions', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/payment-submissions/${id}/approve`)
      .set('Authorization', `Bearer ${reviewToken}`)
      .send({ paymentAccountId: '6f4341e9-66bf-4e6a-b49f-579c2d4d0368' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/payment-submissions/${id}/reject`)
      .set('Authorization', `Bearer ${reviewToken}`)
      .send({ reason: '   ' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/payment-submissions/${id}/reject`)
      .set('Authorization', `Bearer ${reviewToken}`)
      .send({ reason: ' Reference does not match ' })
      .expect(201);

    expect(reviews.reject).toHaveBeenCalledWith(
      expect.any(Object),
      id,
      { reason: 'Reference does not match' },
      expect.any(Object),
    );
  });

  afterAll(async () => app.close());
});
