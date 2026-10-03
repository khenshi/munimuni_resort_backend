import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/auth/auth.service';
import { TokenService } from '../src/auth/services/token.service';

const user = {
  id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  email: 'admin@example.com',
  firstName: 'Test',
  lastName: 'Admin',
  role: 'ADMIN',
  permissions: ['users:read'],
  mustChangePassword: false,
};

const authResponse = {
  accessToken: 'access-token',
  tokenType: 'Bearer' as const,
  expiresIn: 900,
  user,
};

describe('Authentication routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const auth = {
    login: jest.fn(),
    refresh: jest.fn(),
    logout: jest.fn(),
    logoutAll: jest.fn(),
    changePassword: jest.fn(),
    getCurrentUser: jest.fn(),
    updateOwnProfile: jest.fn(),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(AuthService)
      .useValue(auth)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    auth.login.mockResolvedValue({
      response: authResponse,
      refreshToken: 'refresh-token',
    });
    auth.refresh.mockResolvedValue({
      response: authResponse,
      refreshToken: 'replacement-refresh-token',
    });
    auth.logout.mockResolvedValue(undefined);
    auth.getCurrentUser.mockResolvedValue(user);
    auth.updateOwnProfile.mockResolvedValue({
      ...user,
      firstName: 'Updated',
    });
  });

  it('logs in from a trusted origin and sets a protected refresh cookie', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'ADMIN@EXAMPLE.COM', password: 'valid-password' })
      .expect(200);

    expect(response.body).toMatchObject({ tokenType: 'Bearer', user });
    const setCookieHeader = response.headers['set-cookie'] as unknown;
    const refreshCookie = Array.isArray(setCookieHeader)
      ? (setCookieHeader[0] as unknown)
      : setCookieHeader;
    expect(typeof refreshCookie).toBe('string');
    if (typeof refreshCookie !== 'string') throw new Error('Cookie is missing');
    expect(refreshCookie).toContain('munimuni_refresh=refresh-token');
    expect(refreshCookie).toContain('Max-Age=604800');
    expect(refreshCookie).toContain('Path=/api/v1/auth');
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('SameSite=Lax');
    expect(auth.login).toHaveBeenCalledTimes(1);
  });

  it('rejects cookie-issuing requests from an untrusted origin', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', 'https://attacker.example')
      .send({ email: 'admin@example.com', password: 'valid-password' })
      .expect(403);

    expect(auth.login).not.toHaveBeenCalled();
  });

  it('validates login input before calling the service', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'not-an-email', password: '' })
      .expect(400);

    expect(auth.login).not.toHaveBeenCalled();
  });

  it('rotates the refresh cookie', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', 'munimuni_refresh=old-refresh-token')
      .expect(200);

    expect(auth.refresh).toHaveBeenCalledWith('old-refresh-token');
    expect(response.headers['set-cookie']).toEqual(
      expect.arrayContaining([
        expect.stringContaining('munimuni_refresh=replacement-refresh-token'),
      ]),
    );
  });

  it('protects the current-user route with an access JWT', async () => {
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);

    const accessToken = await tokens.signAccessToken({
      sub: user.id,
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: user.role,
      permissions: user.permissions,
      mustChangePassword: false,
    });

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200)
      .expect(user);
  });

  it('allows staff to update only their own profile fields', async () => {
    const accessToken = await tokens.signAccessToken({
      sub: user.id,
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: user.role,
      permissions: user.permissions,
      mustChangePassword: false,
    });

    await request(app.getHttpServer())
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ firstName: ' Updated ' })
      .expect(200)
      .expect({ ...user, firstName: 'Updated' });

    expect(auth.updateOwnProfile).toHaveBeenCalledWith(
      user.id,
      { firstName: 'Updated' },
      { ipAddress: '::ffff:127.0.0.1', userAgent: undefined },
    );
  });

  it('rejects an empty own-profile update', async () => {
    const accessToken = await tokens.signAccessToken({
      sub: user.id,
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: user.role,
      permissions: user.permissions,
      mustChangePassword: false,
    });

    await request(app.getHttpServer())
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({})
      .expect(400);

    expect(auth.updateOwnProfile).not.toHaveBeenCalled();
  });

  afterAll(async () => app.close());
});
