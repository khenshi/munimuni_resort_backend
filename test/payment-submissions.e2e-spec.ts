import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PaymentSubmissionsService } from '../src/payments/payment-submissions.service';
import {
  PAYMENT_SUBMISSION_EXAMPLE,
  PAYMENT_SUBMISSION_LIST_EXAMPLE,
} from '../src/payments/payment-submissions.examples';
import { TINY_VALID_PNG } from './fixtures/images';

describe('Public payment submission routes (e2e)', () => {
  let app: INestApplication<App>;
  const submissions = { submit: jest.fn(), lookup: jest.fn() };

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PaymentSubmissionsService)
      .useValue(submissions)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    submissions.submit.mockResolvedValue(PAYMENT_SUBMISSION_EXAMPLE);
    submissions.lookup.mockResolvedValue(PAYMENT_SUBMISSION_LIST_EXAMPLE);
  });

  it('normalizes and accepts one private proof without authentication', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/public/reservations/payment-submissions')
      .field('bookingReference', ' muni-a1b2c3d4e5f60708 ')
      .field('email', 'MARIA@EXAMPLE.COM')
      .field('amount', '600.00')
      .field('method', 'E_WALLET')
      .field('externalReference', ' GCASH-123456789 ')
      .attach('file', TINY_VALID_PNG, {
        filename: 'proof.png',
        contentType: 'image/png',
      })
      .expect(201)
      .expect(PAYMENT_SUBMISSION_EXAMPLE);

    expect(submissions.submit).toHaveBeenCalledWith(
      expect.any(Object),
      {
        bookingReference: 'MUNI-A1B2C3D4E5F60708',
        email: 'maria@example.com',
        amount: '600.00',
        method: 'E_WALLET',
        externalReference: 'GCASH-123456789',
      },
      expect.any(Object),
    );
  });

  it('validates lookup proof and returns only owned submissions', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/public/reservations/payment-submissions/lookup')
      .send({ bookingReference: 'invalid', email: 'invalid' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/public/reservations/payment-submissions/lookup')
      .send({
        bookingReference: ' muni-a1b2c3d4e5f60708 ',
        email: 'MARIA@EXAMPLE.COM',
      })
      .expect(200)
      .expect(PAYMENT_SUBMISSION_LIST_EXAMPLE);
  });

  afterAll(async () => app.close());
});
