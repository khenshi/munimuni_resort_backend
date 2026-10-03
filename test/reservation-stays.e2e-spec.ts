import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ConflictException, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { ReservationStaysService } from '../src/reservations/reservation-stays.service';
import {
  STAY_READINESS_EXAMPLE,
  CHECKED_IN_RESERVATION_EXAMPLE,
  CHECKED_OUT_RESERVATION_EXAMPLE,
} from '../src/reservations/reservation-stays.examples';

const id = STAY_READINESS_EXAMPLE.reservationId;
describe('Reservation stay routes (e2e)', () => {
  let app: INestApplication<App>, tokens: TokenService;
  const stays = {
    readiness: jest.fn(),
    checkIn: jest.fn(),
    checkOut: jest.fn(),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(ReservationStaysService)
      .useValue(stays)
      .compile();
    app = module.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });
  beforeEach(() => {
    jest.resetAllMocks();
    stays.readiness.mockResolvedValue(STAY_READINESS_EXAMPLE);
    stays.checkIn.mockResolvedValue(CHECKED_IN_RESERVATION_EXAMPLE);
    stays.checkOut.mockResolvedValue(CHECKED_OUT_RESERVATION_EXAMPLE);
  });
  afterAll(async () => app.close());
  const token = (permissions: string[]) =>
    tokens.signAccessToken({
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: 'FRONT_DESK',
      mustChangePassword: false,
      permissions,
    });
  it('protects advisory read and both actions with separate permissions', async () => {
    const read = await token(['reservations:read']);
    await request(app.getHttpServer())
      .get(`/api/v1/reservations/${id}/stay-readiness`)
      .expect(401);
    for (const action of ['check-in', 'check-out']) {
      await request(app.getHttpServer())
        .post(`/api/v1/reservations/${id}/${action}`)
        .expect(401);
      await request(app.getHttpServer())
        .post(`/api/v1/reservations/${id}/${action}`)
        .set('Authorization', `Bearer ${read}`)
        .expect(403);
    }
    await request(app.getHttpServer())
      .get(`/api/v1/reservations/${id}/stay-readiness`)
      .set('Authorization', `Bearer ${read}`)
      .expect(200)
      .expect(STAY_READINESS_EXAMPLE);
  });
  it('permits authorized front desk actions with no ledger or guest-edit grant and no request body', async () => {
    const arrival = await token(['reservations:check-in']);
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/check-in`)
      .set('Authorization', `Bearer ${arrival}`)
      .expect(200)
      .expect(CHECKED_IN_RESERVATION_EXAMPLE);
    expect(stays.checkIn).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'FRONT_DESK' }),
      id,
      expect.any(Object),
    );
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/check-out`)
      .set('Authorization', `Bearer ${arrival}`)
      .expect(403);
    const departure = await token(['reservations:check-out']);
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/check-out`)
      .set('Authorization', `Bearer ${departure}`)
      .send({})
      .expect(200)
      .expect(CHECKED_OUT_RESERVATION_EXAMPLE);
  });
  it('rejects malformed ids and client timestamps/amounts before actions', async () => {
    const access = await token([
      'reservations:read',
      'reservations:check-in',
      'reservations:check-out',
    ]);
    await request(app.getHttpServer())
      .get('/api/v1/reservations/invalid/stay-readiness')
      .set('Authorization', `Bearer ${access}`)
      .expect(400);
    for (const action of ['check-in', 'check-out']) {
      await request(app.getHttpServer())
        .post(`/api/v1/reservations/${id}/${action}`)
        .set('Authorization', `Bearer ${access}`)
        .send({ checkedInAt: '2026-09-01T00:00:00Z', amount: '1.00' })
        .expect(400);
    }
    expect(stays.checkIn).not.toHaveBeenCalled();
    expect(stays.checkOut).not.toHaveBeenCalled();
  });
  it('preserves stable conflict blockers in the standard error envelope', async () => {
    stays.checkIn.mockRejectedValue(
      new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'Reservation is not ready for this stay action',
        blockers: ['UNIT_OCCUPIED'],
      }),
    );
    const access = await token(['reservations:check-in']);
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/check-in`)
      .set('Authorization', `Bearer ${access}`)
      .expect(409)
      .expect({
        statusCode: 409,
        error: 'Conflict',
        message: 'Reservation is not ready for this stay action',
        blockers: ['UNIT_OCCUPIED'],
      });
  });
  it('documents guarded actions, readiness, examples and conflict codes', () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().addBearerAuth().build(),
    );
    for (const action of ['check-in', 'check-out']) {
      const operation = doc.paths[`/api/v1/reservations/{id}/${action}`].post;
      expect(operation?.security).toBeDefined();
      for (const code of ['200', '400', '401', '403', '404', '409'])
        expect(operation?.responses[code]).toBeDefined();
    }
    expect(doc.components?.schemas?.StayConflictResponseDto).toHaveProperty(
      'properties.blockers',
    );
    expect(
      doc.paths['/api/v1/reservations/{id}/stay-readiness'].get?.responses[
        '200'
      ],
    ).toBeDefined();
  });
});
