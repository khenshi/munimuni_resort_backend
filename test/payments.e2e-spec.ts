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
  PAYMENT_HISTORY_EXAMPLE,
  RECORD_PAYMENT_EXAMPLE,
  REFUND_MUTATION_EXAMPLE,
  VOID_PAYMENT_EXAMPLE,
  VOID_REFUND_EXAMPLE,
} from '../src/payments/payments.examples';
import { PaymentsService } from '../src/payments/payments.service';

describe('Payment routes (e2e)', () => {
  let app: INestApplication<App>;
  let readToken: string;
  let createToken: string;
  let refundToken: string;
  let voidToken: string;
  const payments = {
    findHistory: jest.fn(),
    record: jest.fn(),
    voidPayment: jest.fn(),
    recordRefund: jest.fn(),
    voidRefund: jest.fn(),
  };
  const reservationId = PAYMENT_HISTORY_EXAMPLE.reservation.id;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(PaymentsService)
      .useValue(payments)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();

    const tokens = app.get(TokenService);
    const payload = {
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access' as const,
      role: 'FRONT_DESK',
      mustChangePassword: false,
    };
    readToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['payments:read'],
    });
    createToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['payments:create'],
    });
    refundToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['payments:refund'],
    });
    voidToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['payments:void'],
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    payments.findHistory.mockResolvedValue(PAYMENT_HISTORY_EXAMPLE);
    payments.record.mockResolvedValue(RECORD_PAYMENT_EXAMPLE);
    payments.voidPayment.mockResolvedValue(VOID_PAYMENT_EXAMPLE);
    payments.recordRefund.mockResolvedValue(REFUND_MUTATION_EXAMPLE);
    payments.voidRefund.mockResolvedValue(VOID_REFUND_EXAMPLE);
  });

  it('protects history and recording with separate permissions', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/reservations/${reservationId}/payments`)
      .expect(401);
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${reservationId}/payments`)
      .set('Authorization', `Bearer ${readToken}`)
      .send({
        amount: '100.00',
        method: 'CASH',
        receivedAt: '2026-01-02T01:30:00.000Z',
      })
      .expect(403);
  });

  it('returns payment history with read permission', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/reservations/${reservationId}/payments`)
      .set('Authorization', `Bearer ${readToken}`)
      .expect(200)
      .expect(PAYMENT_HISTORY_EXAMPLE);
  });

  it('validates and normalizes payment recording input', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${reservationId}/payments`)
      .set('Authorization', `Bearer ${createToken}`)
      .send({ amount: 100, method: 'CASH', receivedAt: 'invalid' })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${reservationId}/payments`)
      .set('Authorization', `Bearer ${createToken}`)
      .send({
        amount: '2000.00',
        method: 'E_WALLET',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: ' GCASH-123456789 ',
        note: '  ',
        receivedAt: '2026-01-02T09:30:00+08:00',
        idempotencyKey: '260dd52d-3c2c-46de-86f7-44b40ccaf94d',
      })
      .expect(201)
      .expect(RECORD_PAYMENT_EXAMPLE);

    const call = payments.record.mock.calls[0] as unknown as [
      unknown,
      string,
      Record<string, unknown>,
      unknown,
    ];
    expect(call[1]).toBe(reservationId);
    expect(call[2]).toEqual(
      expect.objectContaining({
        externalReference: 'GCASH-123456789',
        note: null,
        receivedAt: '2026-01-02T01:30:00.000Z',
      }),
    );
  });

  it('separates refund and void authority from payment creation', async () => {
    const paymentId = RECORD_PAYMENT_EXAMPLE.payment.id;
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${paymentId}/refunds`)
      .set('Authorization', `Bearer ${createToken}`)
      .send({
        amount: '500.00',
        method: 'CASH',
        reason: 'Adjustment',
        refundedAt: '2026-01-03T01:30:00.000Z',
      })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${paymentId}/void`)
      .set('Authorization', `Bearer ${createToken}`)
      .send({ reason: 'Duplicate' })
      .expect(403);
  });

  it('records normalized refunds and voids financial entries', async () => {
    const paymentId = RECORD_PAYMENT_EXAMPLE.payment.id;
    const refundId = REFUND_MUTATION_EXAMPLE.payment.refunds[0].id;
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${paymentId}/refunds`)
      .set('Authorization', `Bearer ${refundToken}`)
      .send({
        amount: '500.00',
        method: 'E_WALLET',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: ' REF-123 ',
        reason: ' Guest-count adjustment ',
        refundedAt: '2026-01-03T09:30:00+08:00',
      })
      .expect(201)
      .expect(REFUND_MUTATION_EXAMPLE);
    const refundCall = payments.recordRefund.mock.calls[0] as unknown as [
      unknown,
      string,
      Record<string, unknown>,
    ];
    expect(refundCall[2]).toEqual(
      expect.objectContaining({
        externalReference: 'REF-123',
        reason: 'Guest-count adjustment',
        refundedAt: '2026-01-03T01:30:00.000Z',
      }),
    );

    await request(app.getHttpServer())
      .post(`/api/v1/payments/${paymentId}/void`)
      .set('Authorization', `Bearer ${voidToken}`)
      .send({ reason: ' Duplicate entry ' })
      .expect(200)
      .expect(VOID_PAYMENT_EXAMPLE);
    await request(app.getHttpServer())
      .post(`/api/v1/payment-refunds/${refundId}/void`)
      .set('Authorization', `Bearer ${voidToken}`)
      .send({ reason: ' Wrong refund ' })
      .expect(200)
      .expect(VOID_REFUND_EXAMPLE);
  });

  afterAll(async () => app.close());
});
