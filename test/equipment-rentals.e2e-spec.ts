import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ConflictException, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { EquipmentRentalListResponseDto } from '../src/equipment-rentals/dto/equipment-rentals.dto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { EquipmentRentalOperationsService } from '../src/equipment-rentals/equipment-rental-operations.service';
import { EquipmentRentalsService } from '../src/equipment-rentals/equipment-rentals.service';
import {
  RENTAL_EXAMPLE,
  RENTAL_AVAILABILITY_EXAMPLE,
  RETURNED_RENTAL_EXAMPLE,
  CHARGED_RENTAL_EXAMPLE,
  SETTLED_RENTAL_EXAMPLE,
  VOIDED_RENTAL_EXAMPLE,
  EXTENDED_RENTAL_EXAMPLE,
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
    findAll: jest.fn(),
    issue: jest.fn(),
    findOne: jest.fn(),
    availability: jest.fn(),
  };
  const operations = {
    returnRental: jest.fn(),
    addCharge: jest.fn(),
    recordPayment: jest.fn(),
    voidPayment: jest.fn(),
    extend: jest.fn(),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(EquipmentRentalsService)
      .useValue(rentals)
      .overrideProvider(EquipmentRentalOperationsService)
      .useValue(operations)
      .compile();
    app = module.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });
  beforeEach(() => {
    jest.resetAllMocks();
    operations.returnRental.mockResolvedValue(RETURNED_RENTAL_EXAMPLE);
    operations.addCharge.mockResolvedValue(CHARGED_RENTAL_EXAMPLE);
    operations.recordPayment.mockResolvedValue(SETTLED_RENTAL_EXAMPLE);
    operations.voidPayment.mockResolvedValue(VOIDED_RENTAL_EXAMPLE);
    operations.extend.mockResolvedValue(EXTENDED_RENTAL_EXAMPLE);
    rentals.findAll.mockResolvedValue({
      data: [RENTAL_EXAMPLE],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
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
  it('protects and validates paginated staff rental queues', async () => {
    const url = '/api/v1/equipment-rentals';
    await request(app.getHttpServer()).get(url).expect(401);
    await request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${await token(['equipment:read'])}`)
      .expect(403);
    const auth = `Bearer ${await token(['rentals:read'])}`;
    for (const query of [
      'overdue=yes',
      'status=RETURNED&overdue=true',
      'limit=101',
      'from=2026-09-14&to=2026-09-13',
    ]) {
      await request(app.getHttpServer())
        .get(`${url}?${query}`)
        .set('Authorization', auth)
        .expect(400);
    }
    expect(rentals.findAll).not.toHaveBeenCalled();
    const response = await request(app.getHttpServer())
      .get(`${url}?overdue=true&page=1&limit=20`)
      .set('Authorization', auth)
      .expect(200);
    expect(rentals.findAll).toHaveBeenCalledWith({
      overdue: true,
      page: 1,
      limit: 20,
    });
    const list = EquipmentRentalListResponseDto.schema.parse(response.body);
    expect(list.data[0].paymentSummary).toEqual(RENTAL_EXAMPLE.paymentSummary);
    expect(list.pagination.total).toBe(1);
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().addBearerAuth().build(),
    );
    expect(document.paths[url].get?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'overdue' }),
        expect.objectContaining({ name: 'reservationId' }),
      ]),
    );
    expect(document.paths[url].get?.responses['200']).toBeDefined();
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
  it.each([
    [
      'return',
      ['rentals:return'],
      {
        assetConditions: [
          {
            equipmentAssetId: RENTAL_EXAMPLE.equipmentAssetIds[0],
            condition: 'GOOD',
          },
        ],
        idempotencyKey: body.idempotencyKey,
      },
      200,
      RETURNED_RENTAL_EXAMPLE,
    ],
    [
      'charges',
      ['rentals:charges'],
      {
        amount: '20.00',
        reason: 'Late return',
        idempotencyKey: body.idempotencyKey,
      },
      201,
      CHARGED_RENTAL_EXAMPLE,
    ],
    [
      'payments',
      ['rentals:payments'],
      { amount: '20.00', method: 'CASH', idempotencyKey: body.idempotencyKey },
      201,
      SETTLED_RENTAL_EXAMPLE,
    ],
    [
      `payments/${RENTAL_EXAMPLE.payments[0].id}/void`,
      ['rentals:void-payment'],
      { reason: 'Incorrect cash entry', idempotencyKey: body.idempotencyKey },
      200,
      VOIDED_RENTAL_EXAMPLE,
    ],
    [
      'extensions',
      ['rentals:issue', 'rentals:payments'],
      {
        blocks: 1,
        expectedDueAt: RENTAL_EXAMPLE.dueAt,
        expectedRate: body.expectedRate,
        payment: { amount: '50.00', method: 'CASH' },
        idempotencyKey: body.idempotencyKey,
      },
      201,
      EXTENDED_RENTAL_EXAMPLE,
    ],
  ] as const)(
    'protects and serializes rental %s actions',
    async (action, permissions, payload, status, response) => {
      const route = `/api/v1/equipment-rentals/${RENTAL_EXAMPLE.id}/${action}`;
      await request(app.getHttpServer()).post(route).send(payload).expect(401);
      await request(app.getHttpServer())
        .post(route)
        .set('Authorization', `Bearer ${await token(['rentals:read'])}`)
        .send(payload)
        .expect(403);
      await request(app.getHttpServer())
        .post(route)
        .set('Authorization', `Bearer ${await token([...permissions])}`)
        .send(payload)
        .expect(status)
        .expect(response);
    },
  );
  it.each([
    [
      'return',
      ['rentals:return'],
      { returnedAt: RENTAL_EXAMPLE.dueAt, idempotencyKey: body.idempotencyKey },
    ],
    [
      'return',
      ['rentals:return'],
      { quantity: 1, idempotencyKey: body.idempotencyKey },
    ],
    [
      'charges',
      ['rentals:charges'],
      { amount: '20.00', reason: ' ', idempotencyKey: body.idempotencyKey },
    ],
    [
      'payments',
      ['rentals:payments'],
      { amount: '0.00', method: 'CASH', idempotencyKey: body.idempotencyKey },
    ],
    [
      'extensions',
      ['rentals:issue', 'rentals:payments'],
      {
        blocks: 1,
        payment: { amount: '50.00', method: 'CASH' },
        idempotencyKey: body.idempotencyKey,
      },
    ],
  ] as const)(
    'rejects invalid rental %s metadata',
    async (action, permissions, payload) => {
      await request(app.getHttpServer())
        .post(`/api/v1/equipment-rentals/${RENTAL_EXAMPLE.id}/${action}`)
        .set('Authorization', `Bearer ${await token([...permissions])}`)
        .send(payload)
        .expect(400);
      expect(operations.returnRental).not.toHaveBeenCalled();
      expect(operations.addCharge).not.toHaveBeenCalled();
      expect(operations.recordPayment).not.toHaveBeenCalled();
      expect(operations.extend).not.toHaveBeenCalled();
    },
  );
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
