import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { BookingPaymentRequestsService } from '../src/payments/booking-payment-requests.service';
import { CheckoutHoldsService } from '../src/payments/checkout-holds.service';
import {
  BOOKING_PAYMENT_REQUEST_EXAMPLE,
  BOOKING_PAYMENT_REJECTED_LATE_EXAMPLE,
} from '../src/payments/booking-payment-requests.examples';
import { TINY_VALID_PNG } from './fixtures/images';

describe('Combined checkout/payment-proof routes (e2e)', () => {
  let app: INestApplication<App>;
  const submissions = { submit: jest.fn(), lookup: jest.fn() };
  const holds = { start: jest.fn(), findOne: jest.fn(), cancel: jest.fn() };
  const checkoutHoldExample = {
    reference: 'HOLD-A1B2C3D4E5F60708',
    status: 'ACTIVE',
    expiresAt: '2026-09-12T02:10:00.000Z',
    totalAmount: '1200.00',
    paymentOption: 'FULL',
    downpaymentPercentage: 50,
    requiredInitialAmount: '1200.00',
    inventoryHeld: true,
    booking: BOOKING_PAYMENT_REQUEST_EXAMPLE.booking,
  } as const;
  const fields = {
    packageId: '0cbf350d-edcf-49d0-b596-6e42a45be829',
    startDate: '2026-10-01',
    guestCount: 2,
    firstName: ' Maria ',
    lastName: ' Santos ',
    email: 'MARIA@EXAMPLE.COM',
    phone: '+63 917 123 4567',
    selectedExtras: [],
    idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
  };
  const proofFields = {
    holdReference: checkoutHoldExample.reference,
    amount: '1200.00',
    externalReference: 'GCASH-123456789',
    idempotencyKey: '8ef47272-28f4-564c-9865-516122a73a6f',
  };

  beforeAll(async () => {
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(BookingPaymentRequestsService)
      .useValue(submissions)
      .overrideProvider(CheckoutHoldsService)
      .useValue(holds)
      .compile();
    app = fixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    holds.start.mockResolvedValue(checkoutHoldExample);
    holds.findOne.mockResolvedValue(checkoutHoldExample);
    holds.cancel.mockResolvedValue({
      ...checkoutHoldExample,
      status: 'EXPIRED',
      inventoryHeld: false,
    });
    submissions.submit.mockResolvedValue(BOOKING_PAYMENT_REQUEST_EXAMPLE);
    submissions.lookup.mockResolvedValue(BOOKING_PAYMENT_REQUEST_EXAMPLE);
  });

  function checkout() {
    return request(app.getHttpServer())
      .post('/api/v1/public/booking-payment-requests')
      .field(proofFields);
  }

  it('creates a timed hold before submitting proof without a reservation reference', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/public/checkout-holds')
      .send(fields)
      .expect(201)
      .expect(checkoutHoldExample);
    expect(holds.start).toHaveBeenCalledWith(
      expect.objectContaining({
        packageId: fields.packageId,
        guestCount: fields.guestCount,
        selectedExtras: [],
      }),
      expect.any(Object),
    );
    await checkout()
      .attach('file', TINY_VALID_PNG, {
        filename: 'proof.png',
        contentType: 'image/png',
      })
      .expect(201)
      .expect(BOOKING_PAYMENT_REQUEST_EXAMPLE);
    expect(submissions.submit).toHaveBeenCalledWith(
      expect.any(Object),
      {
        ...proofFields,
      },
      expect.any(Object),
    );
  });

  it('cancels publicly with the original hold creation key', async () => {
    await request(app.getHttpServer())
      .post(
        `/api/v1/public/checkout-holds/${checkoutHoldExample.reference}/cancel`,
      )
      .send({ idempotencyKey: fields.idempotencyKey })
      .expect(200)
      .expect({
        ...checkoutHoldExample,
        status: 'EXPIRED',
        inventoryHeld: false,
      });
    expect(holds.cancel).toHaveBeenCalledWith(
      checkoutHoldExample.reference,
      { idempotencyKey: fields.idempotencyKey },
      expect.any(Object),
    );
  });

  it('requires a cancellation key and rejects staff references', async () => {
    await request(app.getHttpServer())
      .post(
        `/api/v1/public/checkout-holds/${checkoutHoldExample.reference}/cancel`,
      )
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/public/checkout-holds/STAFF-HOLD-A1B2C3D4E5F60708/cancel')
      .send({ idempotencyKey: fields.idempotencyKey })
      .expect(400);
    expect(holds.cancel).not.toHaveBeenCalled();
  });

  it('accepts overnight hold details and downpayment proof', async () => {
    const selectedExtras = [
      { extraId: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8' },
      { extraId: 'c9271c63-36dc-4c1e-adc6-27d58b019ba8', quantity: 2 },
    ];
    const response = {
      ...BOOKING_PAYMENT_REQUEST_EXAMPLE,
      paymentOption: 'DOWNPAYMENT',
      requiredInitialAmount: '600.00',
      amount: '600.00',
    };
    submissions.submit.mockResolvedValue(response);
    await request(app.getHttpServer())
      .post('/api/v1/public/checkout-holds')
      .send({
        ...fields,
        endDate: '2026-10-03',
        specialRequests: 'Quiet room requested',
        selectedExtras: JSON.stringify(selectedExtras),
        paymentOption: 'DOWNPAYMENT',
      })
      .expect(201)
      .expect(checkoutHoldExample);
    await request(app.getHttpServer())
      .post('/api/v1/public/booking-payment-requests')
      .field({
        ...proofFields,
        amount: '600.00',
      })
      .attach('file', TINY_VALID_PNG, 'proof.png')
      .expect(201)
      .expect(response);
    expect(submissions.submit).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        holdReference: checkoutHoldExample.reference,
        amount: '600.00',
      }),
      expect.any(Object),
    );
  });

  it('rejects proof submission without a file before the service can accept it', async () => {
    await checkout().expect(400);
    expect(submissions.submit).not.toHaveBeenCalled();
  });

  it('rejects invalid checkout and multiple proof files', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/public/booking-payment-requests')
      .field({ ...proofFields, amount: '0.00' })
      .attach('file', TINY_VALID_PNG, 'proof.png')
      .expect(400);
    await checkout()
      .attach('file', TINY_VALID_PNG, 'one.png')
      .attach('file', TINY_VALID_PNG, 'two.png')
      .expect(400);
    expect(submissions.submit).not.toHaveBeenCalled();
  });

  it('rejects oversized proof uploads before submission', async () => {
    await checkout()
      .attach('file', Buffer.alloc(5 * 1024 * 1024 + 1), 'proof.png')
      .expect(400);
    expect(submissions.submit).not.toHaveBeenCalled();
  });

  it('returns automatic late-payment rejection without claiming a booked slot', async () => {
    submissions.submit.mockResolvedValue(BOOKING_PAYMENT_REJECTED_LATE_EXAMPLE);
    await checkout()
      .attach('file', TINY_VALID_PNG, 'proof.png')
      .expect(201)
      .expect(BOOKING_PAYMENT_REJECTED_LATE_EXAMPLE);
  });

  it('normalizes lookup credentials and strips provider/internal fields', async () => {
    submissions.lookup.mockResolvedValue({
      ...BOOKING_PAYMENT_REQUEST_EXAMPLE,
      proofPublicId: 'private-proof-id',
      idempotencyFingerprint: 'secret',
    });
    await request(app.getHttpServer())
      .post('/api/v1/public/booking-payment-requests/lookup')
      .send({
        reference: ' payreq-a1b2c3d4e5f60708 ',
      })
      .expect(200)
      .expect(BOOKING_PAYMENT_REQUEST_EXAMPLE);
    expect(submissions.lookup).toHaveBeenCalledWith({
      reference: 'PAYREQ-A1B2C3D4E5F60708',
    });
    await request(app.getHttpServer())
      .post('/api/v1/public/booking-payment-requests/lookup')
      .send({ reference: 'MUNI-A1B2C3D4E5F60708', email: 'maria@example.com' })
      .expect(400);
  });

  it('documents combined proof requirements, review state, and standard errors', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Test API').build(),
    );
    const cancellation =
      document.paths['/api/v1/public/checkout-holds/{reference}/cancel']?.post;
    expect(cancellation?.requestBody).toBeDefined();
    for (const code of ['200', '400', '404', '409'])
      expect(cancellation?.responses[code]).toBeDefined();
    const operation =
      document.paths['/api/v1/public/booking-payment-requests']?.post;
    expect(operation?.requestBody).toMatchObject({
      content: {
        'multipart/form-data': {
          schema: {
            required: expect.arrayContaining([
              'file',
              'holdReference',
              'amount',
              'externalReference',
              'idempotencyKey',
            ]) as unknown,
            properties: {
              holdReference: {
                type: 'string',
                example: 'HOLD-0123456789ABCDEF',
              },
            },
          },
        },
      },
    });
    expect(operation?.responses['201']).toMatchObject({
      content: {
        'application/json': {
          examples: { success: { value: BOOKING_PAYMENT_REQUEST_EXAMPLE } },
        },
      },
    });
    for (const code of ['400', '404', '409', '429', '502'])
      expect(operation?.responses[code]).toBeDefined();
  });

  it('rate-limits public request lookup', async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 11; index++) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/public/booking-payment-requests/lookup')
        .send({
          reference: 'PAYREQ-A1B2C3D4E5F60708',
        });
      statuses.push(response.status);
    }
    expect(statuses).toContain(429);
  });

  afterAll(async () => app.close());
});
