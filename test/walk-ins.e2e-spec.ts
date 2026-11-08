import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { WalkInsService } from '../src/reservations/walk-ins.service';
import {
  STAFF_RESERVATION_EXAMPLE,
  WALK_IN_RESERVATION_EXAMPLE,
} from '../src/reservations/reservations.examples';
import { WalkInsController } from '../src/reservations/walk-ins.controller';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

describe('Walk-in HTTP contract', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const service = { create: jest.fn(), evidence: jest.fn() };
  const example = WALK_IN_RESERVATION_EXAMPLE;
  const input = {
    packageId: STAFF_RESERVATION_EXAMPLE.package.id,
    startDate: '2026-10-03',
    guestCount: '4',
    firstName: 'Ana',
    lastName: 'Guest',
    phone: '+639171234567',
    method: 'CASH',
    amount: '1200.00',
    quotedTotalAmount: '1200.00',
    idempotencyKey: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
  };
  const actor = async (permissions: string[]) =>
    tokens.signAccessToken({
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: 'ADMIN',
      permissions,
      mustChangePassword: false,
    });
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(WalkInsService)
      .useValue(service)
      .compile();
    app = module.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    service.create.mockResolvedValue(example);
    service.evidence.mockResolvedValue({ evidence: null });
  });
  afterAll(async () => app.close());

  it('requires both creation permissions', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/reservations/walk-ins')
      .expect(401);
    for (const permissions of [['reservations:create'], ['payments:create']]) {
      await request(app.getHttpServer())
        .post('/api/v1/reservations/walk-ins')
        .set('Authorization', `Bearer ${await actor(permissions)}`)
        .field(input)
        .expect(403);
    }
    expect(service.create).not.toHaveBeenCalled();
  });

  it('accepts a cash walk-in without email, reference, screenshot, or occupant list', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/reservations/walk-ins')
      .set(
        'Authorization',
        `Bearer ${await actor(['reservations:create', 'payments:create'])}`,
      )
      .field(input)
      .expect(201)
      .expect(example);
    expect(service.create).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ guestCount: 4, selectedExtras: [] }),
      undefined,
      expect.any(Object),
    );
  });

  it('requires online reference and accepts an optional screenshot without review permissions', async () => {
    const token = await actor(['reservations:create', 'payments:create']);
    await request(app.getHttpServer())
      .post('/api/v1/reservations/walk-ins')
      .set('Authorization', `Bearer ${token}`)
      .field({ ...input, method: 'E_WALLET' })
      .expect(400);
    expect(service.create).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post('/api/v1/reservations/walk-ins')
      .set('Authorization', `Bearer ${token}`)
      .field({
        ...input,
        method: 'E_WALLET',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: 'TX-123',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/reservations/walk-ins')
      .set('Authorization', `Bearer ${token}`)
      .field({
        ...input,
        method: 'E_WALLET',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: 'TX-123',
      })
      .attach('file', Buffer.from('image-bytes'), {
        filename: 'proof.png',
        contentType: 'image/png',
      })
      .expect(201);
    expect(service.create).toHaveBeenLastCalledWith(
      expect.any(Object),
      expect.objectContaining({ externalReference: 'TX-123' }),
      expect.objectContaining({ mimetype: 'image/png' }),
      expect.any(Object),
    );
  });

  it('protects screenshots using both read permissions', async () => {
    const route = `/api/v1/reservations/walk-ins/${STAFF_RESERVATION_EXAMPLE.id}/payment-evidence`;
    await request(app.getHttpServer()).get(route).expect(401);
    for (const permission of ['reservations:read', 'payments:read']) {
      await request(app.getHttpServer())
        .get(route)
        .set('Authorization', `Bearer ${await actor([permission])}`)
        .expect(403);
    }
    await request(app.getHttpServer())
      .get(route)
      .set(
        'Authorization',
        `Bearer ${await actor(['reservations:read', 'payments:read'])}`,
      )
      .expect(200)
      .expect({ evidence: null });
  });

  it('rejects additional files, unexpected text fields, and malformed money', async () => {
    const token = await actor(['reservations:create', 'payments:create']);
    await request(app.getHttpServer())
      .post('/api/v1/reservations/walk-ins')
      .set('Authorization', `Bearer ${token}`)
      .field({ ...input, paymentOption: 'DOWNPAYMENT' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/reservations/walk-ins')
      .set('Authorization', `Bearer ${token}`)
      .field({ ...input, amount: '1200' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/reservations/walk-ins')
      .set('Authorization', `Bearer ${token}`)
      .field(input)
      .attach('file', Buffer.from('one'), 'one.png')
      .attach('file', Buffer.from('two'), 'two.png')
      .expect(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('documents optional evidence, required amount/reference policy, and booking types', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    const operation = document.paths['/api/v1/reservations/walk-ins'].post;
    expect(operation).toBeDefined();
    expect(JSON.stringify(operation)).toContain('multipart/form-data');
    expect(JSON.stringify(operation)).toContain('externalReference');
    expect(JSON.stringify(operation)).toContain('WALK_IN');
    expect(app.get(WalkInsController)).toBeDefined();
  });
});
