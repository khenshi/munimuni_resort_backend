import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ConflictException, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { EquipmentRentalsService } from '../src/equipment-rentals/equipment-rentals.service';
import {
  RENTAL_EXAMPLE,
  RENTAL_AVAILABILITY_EXAMPLE,
} from '../src/equipment-rentals/equipment-rentals.examples';
const body = {
  reservationId: RENTAL_EXAMPLE.reservationId,
  equipmentTypeId: RENTAL_EXAMPLE.equipmentTypeId,
  quantity: 1,
  blocks: 1,
  expectedRate: RENTAL_AVAILABILITY_EXAMPLE.rate,
  payment: { amount: '50.00', method: 'CASH' },
  idempotencyKey: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
};
describe('Paid equipment rental contracts (e2e)', () => {
  let app: INestApplication<App>, tokens: TokenService;
  const rentals = {
    issue: jest.fn(),
    findOne: jest.fn(),
    availability: jest.fn(),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EquipmentRentalsService)
      .useValue(rentals)
      .compile();
    app = module.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });
  beforeEach(() => {
    jest.resetAllMocks();
    rentals.issue.mockResolvedValue(RENTAL_EXAMPLE);
    rentals.findOne.mockResolvedValue(RENTAL_EXAMPLE);
    rentals.availability.mockResolvedValue(RENTAL_AVAILABILITY_EXAMPLE);
  });
  afterAll(async () => app.close());
  const token = (permissions: string[]) =>
    tokens.signAccessToken({
      sub: RENTAL_EXAMPLE.issuedByUserId,
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: 'FRONT_DESK',
      mustChangePassword: false,
      permissions,
    });
  it('requires authentication and both issuance and payment grants', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/equipment-rentals')
      .send(body)
      .expect(401);
    for (const permissions of [
      ['rentals:issue'],
      ['rentals:payments'],
      ['equipment:update'],
    ]) {
      await request(app.getHttpServer())
        .post('/api/v1/equipment-rentals')
        .set('Authorization', `Bearer ${await token(permissions)}`)
        .send(body)
        .expect(403);
    }
    expect(rentals.issue).not.toHaveBeenCalled();
  });
  it('records an authorized combined payment/issuance request and serializes saved rates', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/equipment-rentals')
      .set(
        'Authorization',
        `Bearer ${await token(['rentals:issue', 'rentals:payments'])}`,
      )
      .send(body)
      .expect(201)
      .expect(RENTAL_EXAMPLE);
    expect(rentals.issue).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'FRONT_DESK' }),
      { ...body, equipmentAssetIds: [] },
      expect.any(Object),
    );
  });
  it.each([
    { issuedAt: '2026-09-13T08:00:00Z' },
    { verified: true },
    { quantity: 0 },
    { blocks: 0 },
    { payment: { amount: '0.00', method: 'CASH' } },
    { equipmentAssetIds: [RENTAL_EXAMPLE.id, RENTAL_EXAMPLE.id] },
  ])('rejects invalid or client-owned metadata %j', async (edit) => {
    await request(app.getHttpServer())
      .post('/api/v1/equipment-rentals')
      .set(
        'Authorization',
        `Bearer ${await token(['rentals:issue', 'rentals:payments'])}`,
      )
      .send({ ...body, ...edit })
      .expect(400);
    expect(rentals.issue).not.toHaveBeenCalled();
  });
  it('exposes rental reads separately from catalog editing', async () => {
    const read = await token(['rentals:read']);
    await request(app.getHttpServer())
      .get(`/api/v1/equipment-rentals/${RENTAL_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${read}`)
      .expect(200)
      .expect(RENTAL_EXAMPLE);
    await request(app.getHttpServer())
      .get(
        `/api/v1/equipment-rentals/availability/${RENTAL_EXAMPLE.equipmentTypeId}`,
      )
      .set('Authorization', `Bearer ${read}`)
      .expect(200)
      .expect(RENTAL_AVAILABILITY_EXAMPLE);
    await request(app.getHttpServer())
      .get(`/api/v1/equipment-rentals/${RENTAL_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${await token(['equipment:read'])}`)
      .expect(403);
  });
  it('returns reviewed business conflicts without swallowing them', async () => {
    rentals.issue.mockRejectedValue(
      new ConflictException('Exact full rental payment is required'),
    );
    await request(app.getHttpServer())
      .post('/api/v1/equipment-rentals')
      .set(
        'Authorization',
        `Bearer ${await token(['rentals:issue', 'rentals:payments'])}`,
      )
      .send(body)
      .expect(409);
  });
  it('publishes the issuance, availability and checkout blocker contracts', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().addBearerAuth().build(),
    );
    expect(
      document.paths['/api/v1/equipment-rentals']?.post?.responses['201'],
    ).toBeDefined();
    expect(
      document.paths['/api/v1/equipment-rentals/availability/{id}']?.get,
    ).toBeDefined();
    const schemas = JSON.stringify(document.components?.schemas);
    expect(schemas).toContain('RENTAL_ITEMS_OUTSTANDING');
    expect(schemas).toContain('RENTAL_PAYMENT_DUE');
    expect(schemas).toContain('expectedRate');
  });
});
