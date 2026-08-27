import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { OccupantsService } from '../src/guests/occupants.service';
import { OCCUPANT_REGISTRATION_EXAMPLE } from '../src/reservations/reservations.examples';

describe('Staff reservation occupant routes (e2e)', () => {
  let app: INestApplication<App>;
  let readToken: string;
  let updateToken: string;
  const occupants = {
    findByReservationId: jest.fn(),
    replaceForStaff: jest.fn(),
  };
  const reservationId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(OccupantsService)
      .useValue(occupants)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();

    const tokens = app.get(TokenService);
    const payload = {
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access' as const,
      role: 'FRONT_DESK',
      mustChangePassword: false,
    };
    readToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['guests:read'],
    });
    updateToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['guests:update'],
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    occupants.findByReservationId.mockResolvedValue(
      OCCUPANT_REGISTRATION_EXAMPLE,
    );
    occupants.replaceForStaff.mockResolvedValue(OCCUPANT_REGISTRATION_EXAMPLE);
  });

  it('protects occupant details and replacement separately', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/reservations/${reservationId}/occupants`)
      .expect(401);
    await request(app.getHttpServer())
      .put(`/api/v1/reservations/${reservationId}/occupants`)
      .set('Authorization', `Bearer ${readToken}`)
      .send({ occupants: [] })
      .expect(403);
  });

  it('returns registration details with read permission', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/reservations/${reservationId}/occupants`)
      .set('Authorization', `Bearer ${readToken}`)
      .expect(200)
      .expect(OCCUPANT_REGISTRATION_EXAMPLE);
  });

  it('validates and normalizes replacement input', async () => {
    await request(app.getHttpServer())
      .put(`/api/v1/reservations/${reservationId}/occupants`)
      .set('Authorization', `Bearer ${updateToken}`)
      .send({ occupants: [{ firstName: '', category: 'UNKNOWN' }] })
      .expect(400);

    await request(app.getHttpServer())
      .put(`/api/v1/reservations/${reservationId}/occupants`)
      .set('Authorization', `Bearer ${updateToken}`)
      .send({
        occupants: [
          {
            firstName: ' Maria ',
            lastName: ' Santos ',
            category: 'ADULT',
            phone: '+63 917 123 4567',
          },
        ],
      })
      .expect(200)
      .expect(OCCUPANT_REGISTRATION_EXAMPLE);

    const replaceCall = occupants.replaceForStaff.mock.calls[0] as unknown as [
      unknown,
      string,
      { occupants: unknown[] },
    ];
    expect(replaceCall[2].occupants[0]).toEqual(
      expect.objectContaining({
        firstName: 'Maria',
        lastName: 'Santos',
        phone: '+639171234567',
      }),
    );
  });

  afterAll(async () => app.close());
});
