import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { SettingsService } from '../src/settings/settings.service';

const response = {
  bookingChangeFee: '0.00',
  bookingCancellationFee: '0.00',
  bookingChangeCutoffDays: 0,
  bookingCancellationCutoffDays: 0,
  bookingChangePaymentWindowMinutes: 30,
  checkoutHoldMinutes: 10,
  dayTourDailyCapacity: 100,
  overnightCheckInTime: '14:00',
  overnightCheckOutTime: '12:00',
  dayTourCheckInTime: '08:00',
  dayTourCheckOutTime: '17:00',
  rentalOpeningTime: '06:00',
  rentalCutoffTime: '17:00',
  reservationDownpaymentPercentage: 50,
  updatedAt: '2026-08-29T00:00:00.000Z',
};

describe('Resort settings routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const settings = { findOne: jest.fn(), update: jest.fn() };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(SettingsService)
      .useValue(settings)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    settings.findOne.mockResolvedValue(response);
    settings.update.mockResolvedValue({
      ...response,
      dayTourDailyCapacity: 150,
    });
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

  it('protects read and update with separate permissions', async () => {
    await request(app.getHttpServer()).get('/api/v1/settings').expect(401);
    const readToken = await token(['settings:read']);
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${readToken}`)
      .send({ dayTourDailyCapacity: 150 })
      .expect(403);
  });

  it('reads and validates updates', async () => {
    const accessToken = await token(['settings:read', 'settings:update']);
    await request(app.getHttpServer())
      .get('/api/v1/settings')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200)
      .expect(response);
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ dayTourDailyCapacity: 0 })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ dayTourDailyCapacity: 150 })
      .expect(200)
      .expect({ ...response, dayTourDailyCapacity: 150 });
  });

  it.each([
    { reservationDepositPercentage: 50 },
    { dayTourDailyCapacity: 150, reservationDepositPercentage: 100 },
    {},
  ])(
    'rejects retired settings rather than silently ignoring them: %j',
    async (body) => {
      const accessToken = await token(['settings:update']);
      await request(app.getHttpServer())
        .patch('/api/v1/settings')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body)
        .expect(400);
      expect(settings.update).not.toHaveBeenCalled();
    },
  );

  it.each(['24:00', '2pm', '8:00', '17:60'])(
    'rejects invalid operating time %s',
    async (time) => {
      const accessToken = await token(['settings:update']);
      await request(app.getHttpServer())
        .patch('/api/v1/settings')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ overnightCheckInTime: time })
        .expect(400);
      expect(settings.update).not.toHaveBeenCalled();
    },
  );
  it('accepts a partial time edit using settings permission', async () => {
    const accessToken = await token(['settings:update']);
    settings.update.mockResolvedValue({
      ...response,
      overnightCheckInTime: '15:00',
    });
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ overnightCheckInTime: '15:00' })
      .expect(200)
      .expect({ ...response, overnightCheckInTime: '15:00' });
    expect(settings.update).toHaveBeenCalledWith(
      expect.any(Object),
      { overnightCheckInTime: '15:00' },
      expect.any(Object),
    );
  });
  it('accepts rental clock edits and rejects malformed clocks', async () => {
    const accessToken = await token(['settings:update']);
    settings.update.mockResolvedValue({
      ...response,
      rentalOpeningTime: '07:00',
    });
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ rentalOpeningTime: '07:00' })
      .expect(200);
    expect(settings.update).toHaveBeenCalledWith(
      expect.any(Object),
      { rentalOpeningTime: '07:00' },
      expect.any(Object),
    );
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ rentalCutoffTime: '25:00' })
      .expect(400);
  });
  it('updates and validates the configurable reservation downpayment percentage', async () => {
    const accessToken = await token(['settings:update']);
    settings.update.mockResolvedValue({
      ...response,
      reservationDownpaymentPercentage: 35,
    });
    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ reservationDownpaymentPercentage: 35 })
      .expect(200)
      .expect({ ...response, reservationDownpaymentPercentage: 35 });
    expect(settings.update).toHaveBeenCalledWith(
      expect.any(Object),
      { reservationDownpaymentPercentage: 35 },
      expect.any(Object),
    );

    await request(app.getHttpServer())
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ reservationDownpaymentPercentage: 100 })
      .expect(400);
    expect(settings.update).toHaveBeenCalledTimes(1);
  });
  afterAll(async () => app.close());
});
