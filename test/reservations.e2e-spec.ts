import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import type {
  AccessTokenPayload,
  SessionContext,
} from '../src/auth/auth.types';
import type { UpdateReservationStatusDto } from '../src/reservations/dto/reservations.dto';
import { ReservationManagementService } from '../src/reservations/reservation-management.service';
import {
  PACKAGE_AVAILABILITY_EXAMPLE,
  PUBLIC_RESERVATION_EXAMPLE,
  PUBLIC_RESERVATION_QUOTE_EXAMPLE,
  STAFF_RESERVATION_EXAMPLE,
  STAFF_RESERVATION_LIST_EXAMPLE,
} from '../src/reservations/reservations.examples';
import { ReservationsService } from '../src/reservations/reservations.service';

describe('Reservation routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const publicReservations = {
    checkPackageAvailability: jest.fn(),
    quotePublic: jest.fn(),
    createPublic: jest.fn(),
    createStaff: jest.fn(),
    lookupPublic: jest.fn(),
  };
  const management = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    updateStatus: jest.fn(),
    updateNotes: jest.fn(),
    replaceAssignments: jest.fn(),
    extendPaymentDeadline: jest.fn(),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(ReservationsService)
      .useValue(publicReservations)
      .overrideProvider(ReservationManagementService)
      .useValue(management)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    publicReservations.checkPackageAvailability.mockResolvedValue(
      PACKAGE_AVAILABILITY_EXAMPLE,
    );
    publicReservations.quotePublic.mockResolvedValue(
      PUBLIC_RESERVATION_QUOTE_EXAMPLE,
    );
    publicReservations.createPublic.mockResolvedValue(
      PUBLIC_RESERVATION_EXAMPLE,
    );
    publicReservations.createStaff.mockResolvedValue(
      STAFF_RESERVATION_EXAMPLE.id,
    );
    publicReservations.lookupPublic.mockResolvedValue(
      PUBLIC_RESERVATION_EXAMPLE,
    );
    management.findAll.mockResolvedValue(STAFF_RESERVATION_LIST_EXAMPLE);
    management.findOne.mockResolvedValue(STAFF_RESERVATION_EXAMPLE);
    management.updateStatus.mockResolvedValue(STAFF_RESERVATION_EXAMPLE);
    management.updateNotes.mockResolvedValue(STAFF_RESERVATION_EXAMPLE);
    management.replaceAssignments.mockResolvedValue(STAFF_RESERVATION_EXAMPLE);
    management.extendPaymentDeadline.mockResolvedValue(
      STAFF_RESERVATION_EXAMPLE,
    );
  });

  it('exposes validated availability without authentication', async () => {
    await request(app.getHttpServer())
      .get(
        '/api/v1/public/packages/BASIC-DAY-TOUR/availability?startDate=2026-09-05&guestCount=4',
      )
      .expect(200)
      .expect(PACKAGE_AVAILABILITY_EXAMPLE);

    expect(publicReservations.checkPackageAvailability).toHaveBeenCalledWith(
      'basic-day-tour',
      { startDate: '2026-09-05', guestCount: 4 },
    );
  });

  it('retires unpaid public creation and preserves normalized historical lookup', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/public/reservations')
      .send({ packageId: PUBLIC_RESERVATION_EXAMPLE.package.id, guestCount: 4 })
      .expect(410)
      .expect(({ body }) => {
        expect((body as { message: string }).message).toContain(
          '/api/v1/public/booking-payment-requests',
        );
      });
    expect(publicReservations.createPublic).not.toHaveBeenCalled();

    await request(app.getHttpServer())
      .post('/api/v1/public/reservations/lookup')
      .send({
        bookingReference: ' muni-a1b2c3d4e5f60708 ',
      })
      .expect(200)
      .expect(PUBLIC_RESERVATION_EXAMPLE);
    expect(publicReservations.lookupPublic).toHaveBeenCalledWith({
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
    });
  });

  it('exposes a validated public reservation quote', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/public/reservations/quote')
      .send({
        packageId: PUBLIC_RESERVATION_QUOTE_EXAMPLE.package.id,
        startDate: '2026-09-10',
        endDate: '2026-09-13',
        guestCount: 8,
      })
      .expect(200)
      .expect(PUBLIC_RESERVATION_QUOTE_EXAMPLE)
      .expect(({ body }) => {
        const quote = body as {
          payment: unknown;
          pricing: { totalAmount: string };
        };
        expect(quote.payment).toEqual({
          fullPaymentRequired: true,
          requiredAmount: quote.pricing.totalAmount,
        });
        expect(body).not.toHaveProperty('deposit');
        expect((body as { schedule: unknown }).schedule).toEqual(
          PUBLIC_RESERVATION_QUOTE_EXAMPLE.schedule,
        );
      });

    expect(publicReservations.quotePublic).toHaveBeenCalledWith({
      packageId: PUBLIC_RESERVATION_QUOTE_EXAMPLE.package.id,
      startDate: '2026-09-10',
      endDate: '2026-09-13',
      guestCount: 8,
      selectedExtras: [],
    });
  });

  it('protects staff routes with separate read, update, and assign permissions', async () => {
    await request(app.getHttpServer()).get('/api/v1/reservations').expect(401);

    const readToken = await accessToken(tokens, ['reservations:read']);
    await request(app.getHttpServer())
      .get('/api/v1/reservations?page=1&limit=20')
      .set('Authorization', `Bearer ${readToken}`)
      .expect(200)
      .expect(STAFF_RESERVATION_LIST_EXAMPLE);
    await request(app.getHttpServer())
      .patch(`/api/v1/reservations/${STAFF_RESERVATION_EXAMPLE.id}/status`)
      .set('Authorization', `Bearer ${readToken}`)
      .send({ status: 'CONFIRMED' })
      .expect(403);

    const updateToken = await accessToken(tokens, ['reservations:update']);
    await request(app.getHttpServer())
      .patch(`/api/v1/reservations/${STAFF_RESERVATION_EXAMPLE.id}/status`)
      .set('Authorization', `Bearer ${updateToken}`)
      .send({ status: 'CONFIRMED' })
      .expect(200);
    const updateCall = management.updateStatus.mock.calls[0] as unknown as [
      AccessTokenPayload,
      string,
      UpdateReservationStatusDto,
      SessionContext,
    ];
    expect(typeof updateCall[0].sub).toBe('string');
    expect(updateCall[1]).toBe(STAFF_RESERVATION_EXAMPLE.id);
    expect(updateCall[2]).toEqual({ status: 'CONFIRMED' });
    expect(typeof updateCall[3].ipAddress).toBe('string');

    const assignToken = await accessToken(tokens, ['reservations:assign']);
    await request(app.getHttpServer())
      .put(`/api/v1/reservations/${STAFF_RESERVATION_EXAMPLE.id}/assignments`)
      .set('Authorization', `Bearer ${assignToken}`)
      .send({ assignments: [] })
      .expect(200);
    expect(management.replaceAssignments).toHaveBeenCalledTimes(1);
  });

  it('retires unpaid staff creation while preserving authorization', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/reservations')
      .send({})
      .expect(401);
    const readToken = await accessToken(tokens, ['reservations:read']);
    await request(app.getHttpServer())
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${readToken}`)
      .send({})
      .expect(403);
    const createToken = await accessToken(tokens, ['reservations:create']);
    await request(app.getHttpServer())
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${createToken}`)
      .send({ packageId: PUBLIC_RESERVATION_EXAMPLE.package.id, guestCount: 4 })
      .expect(410);
    expect(publicReservations.createStaff).not.toHaveBeenCalled();
    expect(management.findOne).not.toHaveBeenCalled();
  });

  it('rejects duplicate unit assignments before calling the service', async () => {
    const token = await accessToken(tokens, ['reservations:assign']);
    const unitId = '7df3616b-17ce-453b-8754-405011f62f5e';
    await request(app.getHttpServer())
      .put(`/api/v1/reservations/${STAFF_RESERVATION_EXAMPLE.id}/assignments`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        assignments: [
          {
            accommodationTypeId: 'ce56cc18-9272-490c-900a-c459db55fef5',
            unitIds: [unitId],
          },
          {
            accommodationTypeId: 'eef037f1-6a45-456d-9df3-7c097f7304ad',
            unitIds: [unitId],
          },
        ],
      })
      .expect(400);
    expect(management.replaceAssignments).not.toHaveBeenCalled();
  });

  it('protects and validates payment-deadline extensions', async () => {
    const route = `/api/v1/reservations/${STAFF_RESERVATION_EXAMPLE.id}/payment-deadline`;
    const updateToken = await accessToken(tokens, ['reservations:update']);
    await request(app.getHttpServer())
      .post(route)
      .set('Authorization', `Bearer ${updateToken}`)
      .send({
        paymentDeadline: '2026-08-27T08:00:00.000Z',
        reason: 'Customer requested more time',
      })
      .expect(403);

    const reviewToken = await accessToken(tokens, ['payments:review']);
    await request(app.getHttpServer())
      .post(route)
      .set('Authorization', `Bearer ${reviewToken}`)
      .send({ paymentDeadline: 'invalid', reason: '' })
      .expect(400);
    await request(app.getHttpServer())
      .post(route)
      .set('Authorization', `Bearer ${reviewToken}`)
      .send({
        paymentDeadline: '2026-09-01T16:00:00+08:00',
        reason: 'Customer requested more time',
      })
      .expect(200)
      .expect(STAFF_RESERVATION_EXAMPLE);

    expect(management.extendPaymentDeadline).toHaveBeenCalledWith(
      expect.any(Object),
      STAFF_RESERVATION_EXAMPLE.id,
      {
        paymentDeadline: '2026-09-01T08:00:00.000Z',
        reason: 'Customer requested more time',
      },
      expect.any(Object),
    );
  });

  it.each(['CHECKED_IN', 'CHECKED_OUT'])(
    'filters lifecycle state %s but rejects generic lifecycle actions',
    async (status) => {
      const token = await accessToken(tokens, [
        'reservations:read',
        'reservations:update',
      ]);
      await request(app.getHttpServer())
        .get(`/api/v1/reservations?status=${status}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(management.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ status }),
      );
      await request(app.getHttpServer())
        .patch(`/api/v1/reservations/${STAFF_RESERVATION_EXAMPLE.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status })
        .expect(400);
      expect(management.updateStatus).not.toHaveBeenCalled();
    },
  );
  afterAll(async () => app.close());
  it('accepts strict overdue filters and rejects conflicting status', async () => {
    const token = await accessToken(tokens, ['reservations:read']);
    await request(app.getHttpServer())
      .get('/api/v1/reservations?overdue=false')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(management.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ overdue: false }),
    );
    await request(app.getHttpServer())
      .get('/api/v1/reservations?overdue=true&status=CONFIRMED')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/reservations?overdue=1')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });
});

function accessToken(
  tokens: TokenService,
  permissions: string[],
): Promise<string> {
  return tokens.signAccessToken({
    sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
    type: 'access',
    role: 'ADMIN',
    permissions,
    mustChangePassword: false,
  });
}
