import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import {
  GUEST_PROFILE_DETAIL_EXAMPLE,
  GUEST_PROFILE_EXAMPLE,
  GUEST_PROFILE_LIST_EXAMPLE,
} from '../src/common/http/swagger-success.examples';
import { GuestsService } from '../src/guests/guests.service';

describe('Guest profile routes (e2e)', () => {
  let app: INestApplication<App>;
  let readToken: string;
  let updateToken: string;
  const guests = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
  };

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(GuestsService)
      .useValue(guests)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();

    const tokens = app.get(TokenService);
    const payload = {
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access' as const,
      role: 'MANAGER',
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
    guests.findAll.mockResolvedValue(GUEST_PROFILE_LIST_EXAMPLE);
    guests.findOne.mockResolvedValue(GUEST_PROFILE_DETAIL_EXAMPLE);
    guests.update.mockResolvedValue(GUEST_PROFILE_EXAMPLE);
  });

  it('requires authentication and route permissions', async () => {
    await request(app.getHttpServer()).get('/api/v1/guests').expect(401);
    await request(app.getHttpServer())
      .patch(`/api/v1/guests/${GUEST_PROFILE_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${readToken}`)
      .send({ firstName: 'Maria' })
      .expect(403);
  });

  it('lists and retrieves guest history with read permission', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/guests?search=maria&page=1&limit=20')
      .set('Authorization', `Bearer ${readToken}`)
      .expect(200)
      .expect(GUEST_PROFILE_LIST_EXAMPLE);
    await request(app.getHttpServer())
      .get(`/api/v1/guests/${GUEST_PROFILE_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${readToken}`)
      .expect(200)
      .expect(GUEST_PROFILE_DETAIL_EXAMPLE);
  });

  it('validates and normalizes staff profile corrections', async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/guests/${GUEST_PROFILE_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${updateToken}`)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/api/v1/guests/${GUEST_PROFILE_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${updateToken}`)
      .send({ email: 'MARIA@EXAMPLE.COM', phone: '+63 917 123 4567' })
      .expect(200)
      .expect(GUEST_PROFILE_EXAMPLE);

    const updateCall = guests.update.mock.calls[0] as unknown as [
      unknown,
      string,
      { email: string; phone: string },
    ];
    const dto = updateCall[2];
    expect(dto).toEqual({
      email: 'maria@example.com',
      phone: '+639171234567',
    });
  });

  afterAll(async () => app.close());
});
