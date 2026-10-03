import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { AdditionalChargesService } from '../src/payments/additional-charges.service';

const reservationId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const charge = {
  id: '9bd846a6-13e0-47d3-8fd8-f79bfa2215bc',
  reservationId,
  bookingExtraId: null,
  name: 'Extra towel',
  description: 'One additional towel',
  quantity: 2,
  unitPrice: '75.00',
  subtotal: '150.00',
  createdAt: '2026-09-13T02:00:00.000Z',
  recordedBy: {
    id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    firstName: 'Ana',
    lastName: 'Reyes',
    email: 'ana@example.com',
  },
};

describe('Reservation additional-charge routes (e2e)', () => {
  let app: INestApplication<App>;
  let updateToken: string;
  const charges = { list: jest.fn(), add: jest.fn(), decline: jest.fn() };

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(AdditionalChargesService)
      .useValue(charges)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();

    const tokens = app.get(TokenService);
    updateToken = await tokens.signAccessToken({
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: 'FRONT_DESK',
      mustChangePassword: false,
      permissions: ['reservations:update'],
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    charges.list.mockResolvedValue({ data: [charge] });
    charges.add.mockResolvedValue(charge);
    charges.decline.mockResolvedValue({ declined: true });
  });

  it('requires reservation update permission and lists recorded charges', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/reservations/${reservationId}/additional-charges`)
      .expect(401);
    await request(app.getHttpServer())
      .get(`/api/v1/reservations/${reservationId}/additional-charges`)
      .set('Authorization', `Bearer ${updateToken}`)
      .expect(200)
      .expect({ data: [charge] });
    expect(charges.list).toHaveBeenCalledWith(reservationId);
  });

  it('normalizes and forwards an approved addition', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${reservationId}/additional-charges`)
      .set('Authorization', `Bearer ${updateToken}`)
      .send({
        name: ' Extra towel ',
        description: ' One additional towel ',
        quantity: 2,
        unitPrice: '75.00',
        idempotencyKey: '260dd52d-3c2c-46de-86f7-44b40ccaf94d',
      })
      .expect(201)
      .expect(charge);

    expect(charges.add).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c' }),
      reservationId,
      {
        name: 'Extra towel',
        description: 'One additional towel',
        quantity: 2,
        unitPrice: '75.00',
        idempotencyKey: '260dd52d-3c2c-46de-86f7-44b40ccaf94d',
      },
      expect.any(Object),
    );
  });

  it('records a staff decline without creating a pending charge', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${reservationId}/additional-charges/decline`)
      .set('Authorization', `Bearer ${updateToken}`)
      .send({
        name: 'Pool towel',
        description: 'Requested at arrival',
        reason: 'Guest declined the posted price',
      })
      .expect(201)
      .expect({ declined: true });
    expect(charges.decline).toHaveBeenCalledWith(
      expect.any(Object),
      reservationId,
      {
        name: 'Pool towel',
        description: 'Requested at arrival',
        reason: 'Guest declined the posted price',
      },
      expect.any(Object),
    );
  });

  afterAll(async () => app.close());
});
