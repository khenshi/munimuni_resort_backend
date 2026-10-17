import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { TokenService } from '../src/auth/services/token.service';
import { StaffCheckoutHoldsService } from '../src/payments/staff-checkout-holds.service';
import { BOOKING_PAYMENT_REQUEST_EXAMPLE } from '../src/payments/booking-payment-requests.examples';
import { RECORD_PAYMENT_EXAMPLE } from '../src/payments/payments.examples';
import { STAFF_RESERVATION_EXAMPLE } from '../src/reservations/reservations.examples';
import { TINY_VALID_PNG } from './fixtures/images';

describe('Staff checkout hold routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const holds = {
    start: jest.fn(),
    findOne: jest.fn(),
    complete: jest.fn(),
  };
  const staffHold = {
    reference: 'STAFF-HOLD-A1B2C3D4E5F60708',
    status: 'ACTIVE',
    expiresAt: '2026-10-16T02:10:00.000Z',
    totalAmount: '1200.00',
    paymentOption: 'FULL',
    downpaymentPercentage: 50,
    requiredInitialAmount: '1200.00',
    inventoryHeld: true,
    booking: BOOKING_PAYMENT_REQUEST_EXAMPLE.booking,
  };
  const completion = {
    reservation: STAFF_RESERVATION_EXAMPLE,
    payment: RECORD_PAYMENT_EXAMPLE,
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(StaffCheckoutHoldsService)
      .useValue(holds)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    holds.start.mockResolvedValue(staffHold);
    holds.findOne.mockResolvedValue(staffHold);
    holds.complete.mockResolvedValue(completion);
  });

  const token = (permissions: string[]) =>
    tokens.signAccessToken({
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: 'ADMIN',
      mustChangePassword: false,
      permissions,
    });

  it('requires staff permissions and creates an advance hold at the payment step', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/checkout-holds/staff')
      .send({})
      .expect(401);

    const createOnly = await token(['reservations:create']);
    await request(app.getHttpServer())
      .post('/api/v1/checkout-holds/staff')
      .set('Authorization', `Bearer ${createOnly}`)
      .send({})
      .expect(403);

    const createAndPay = await token([
      'reservations:create',
      'payments:create',
    ]);
    const response = await request(app.getHttpServer())
      .post('/api/v1/checkout-holds/staff')
      .set('Authorization', `Bearer ${createAndPay}`)
      .send({
        packageId: '0cbf350d-edcf-49d0-b596-6e42a45be829',
        startDate: '2026-10-20',
        guestCount: 2,
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
        selectedExtras: [],
        idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
      })
      .expect(201);
    expect((response.body as { reference: string }).reference).toMatch(
      /^STAFF-HOLD-/,
    );
    expect(holds.start).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      }),
      expect.objectContaining({
        packageId: '0cbf350d-edcf-49d0-b596-6e42a45be829',
      }),
      expect.any(Object),
    );
  });

  it('completes a staff hold as one confirmed reservation and payment', async () => {
    const createAndPay = await token([
      'reservations:create',
      'payments:create',
    ]);
    await request(app.getHttpServer())
      .post('/api/v1/checkout-holds/staff/STAFF-HOLD-A1B2C3D4E5F60708/complete')
      .set('Authorization', `Bearer ${createAndPay}`)
      .field({
        amount: '1200.00',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: 'GCASH-123456789',
        idempotencyKey: '8ef47272-28f4-564c-9865-516122a73a6f',
      })
      .attach('file', TINY_VALID_PNG, 'proof.png')
      .expect(201)
      .expect(completion);
    expect(holds.complete).toHaveBeenCalledWith(
      expect.any(Object),
      'STAFF-HOLD-A1B2C3D4E5F60708',
      expect.objectContaining({ amount: '1200.00' }),
      expect.objectContaining({ originalname: 'proof.png' }),
      expect.any(Object),
    );
  });

  it('keeps the public hold route from accepting staff references', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/public/checkout-holds/STAFF-HOLD-A1B2C3D4E5F60708')
      .expect(400);
  });

  it('documents the protected staff hold operations and completion conflicts', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Test API').build(),
    );
    const complete =
      document.paths['/api/v1/checkout-holds/staff/{reference}/complete']?.post;
    expect(complete?.requestBody).toMatchObject({
      content: {
        'multipart/form-data': {
          schema: {
            required: expect.arrayContaining([
              'amount',
              'paymentAccountId',
              'externalReference',
              'idempotencyKey',
              'file',
            ]) as unknown,
          },
        },
      },
    });
    for (const code of ['400', '404', '409', '410', '502'])
      expect(complete?.responses[code]).toBeDefined();
  });

  afterAll(async () => app.close());
});
