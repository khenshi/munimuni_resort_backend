import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { TokenService } from '../src/auth/services/token.service';
import { PaymentAccountsService } from '../src/settings/payment-accounts.service';
import { TINY_VALID_PNG } from './fixtures/images';

const account = {
  id: '6f4341e9-66bf-4e6a-b49f-579c2d4d0368',
  institution: 'Example Bank',
  method: 'BANK_TRANSFER',
  accountName: 'Example Resort',
  accountNumber: '0001234567',
  instructions: null,
  position: 0,
  isActive: true,
  qr: { url: 'https://example.com/qr.png', width: 256, height: 256 },
  createdAt: '2026-10-09T00:00:00.000Z',
  updatedAt: '2026-10-09T00:00:00.000Z',
};

describe('Receiving account routes (e2e)', () => {
  let app: INestApplication<App>;
  let readToken: string;
  let updateToken: string;
  const accounts = {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    uploadQr: jest.fn(),
    removeQr: jest.fn(),
  };
  beforeAll(async () => {
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(PaymentAccountsService)
      .useValue(accounts)
      .compile();
    app = fixture.createNestApplication();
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
    readToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['settings:read'],
    });
    updateToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['settings:update'],
    });
  });
  beforeEach(() => {
    jest.clearAllMocks();
    accounts.list.mockResolvedValue({
      data: [{ ...account, providerAssetId: 'private-provider-id' }],
    });
    accounts.create.mockResolvedValue(account);
    accounts.update.mockResolvedValue({ ...account, isActive: false });
    accounts.uploadQr.mockResolvedValue(account);
    accounts.removeQr.mockResolvedValue({ ...account, qr: null });
  });

  it('publishes payment instructions without auth, caching, or internal metadata', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/public/payment-accounts')
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect(accounts.list).toHaveBeenCalledWith(true);
    expect(response.body).toEqual({
      data: [
        {
          id: account.id,
          institution: account.institution,
          method: account.method,
          accountName: account.accountName,
          accountNumber: account.accountNumber,
          instructions: null,
          position: 0,
          qr: account.qr,
        },
      ],
    });
    expect(JSON.stringify(response.body)).not.toContain('private-provider-id');
  });

  it('protects management reads and mutations with the appropriate permissions', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/settings/payment-accounts')
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/settings/payment-accounts')
      .set('Authorization', `Bearer ${updateToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/settings/payment-accounts')
      .set('Authorization', `Bearer ${readToken}`)
      .expect(200);
    for (const [method, path] of [
      ['post', '/api/v1/settings/payment-accounts'],
      ['patch', `/api/v1/settings/payment-accounts/${account.id}`],
      ['post', `/api/v1/settings/payment-accounts/${account.id}/qr`],
      ['delete', `/api/v1/settings/payment-accounts/${account.id}/qr`],
    ] as const) {
      await request(app.getHttpServer())
        [method](path)
        .set('Authorization', `Bearer ${readToken}`)
        .expect(403);
    }
  });

  it('creates typed accounts and changes active status without bank verification', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/settings/payment-accounts')
      .set('Authorization', `Bearer ${updateToken}`)
      .send({
        institution: ' Example Bank ',
        method: 'BANK_TRANSFER',
        accountName: 'Example Resort',
        accountNumber: '0001234567',
      })
      .expect(201);
    expect(accounts.create).toHaveBeenCalledWith(
      expect.any(Object),
      {
        institution: 'Example Bank',
        method: 'BANK_TRANSFER',
        accountName: 'Example Resort',
        accountNumber: '0001234567',
        isActive: true,
        position: 0,
      },
      expect.any(Object),
    );
    await request(app.getHttpServer())
      .patch(`/api/v1/settings/payment-accounts/${account.id}`)
      .set('Authorization', `Bearer ${updateToken}`)
      .send({ isActive: false })
      .expect(200);
    expect(accounts.update).toHaveBeenCalledWith(
      expect.any(Object),
      account.id,
      { isActive: false },
      expect.any(Object),
    );
    await request(app.getHttpServer())
      .patch(`/api/v1/settings/payment-accounts/${account.id}`)
      .set('Authorization', `Bearer ${updateToken}`)
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/settings/payment-accounts')
      .set('Authorization', `Bearer ${updateToken}`)
      .send({ ...account, method: 'CASH' })
      .expect(400);
  });

  it('uploads and removes QR images while preserving the account', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/settings/payment-accounts/${account.id}/qr`)
      .set('Authorization', `Bearer ${updateToken}`)
      .attach('file', TINY_VALID_PNG, {
        filename: 'qr.png',
        contentType: 'image/png',
      })
      .expect(201);
    expect(accounts.uploadQr).toHaveBeenCalledWith(
      expect.any(Object),
      account.id,
      expect.objectContaining({ buffer: TINY_VALID_PNG }),
      expect.any(Object),
    );
    await request(app.getHttpServer())
      .delete(`/api/v1/settings/payment-accounts/${account.id}/qr`)
      .set('Authorization', `Bearer ${updateToken}`)
      .expect(200)
      .expect({ ...account, qr: null });
  });

  it('documents the public account list and both required classification bodies', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    expect(
      document.paths['/api/v1/public/payment-accounts']?.get?.responses['200'],
    ).toBeDefined();
    expect(document.components?.schemas?.ApproveOnlinePaymentDto).toMatchObject(
      { required: ['paymentAccountId'] },
    );
    for (const path of [
      '/api/v1/booking-payment-requests/{id}/approve',
      '/api/v1/payment-submissions/{id}/approve',
    ]) {
      expect(document.paths[path]?.post?.requestBody).toMatchObject({
        required: true,
      });
    }
  });

  afterAll(async () => app.close());
});
