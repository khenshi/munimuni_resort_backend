import {
  INestApplication,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/auth/auth.service';
import {
  PasswordRecoveryService,
  RECOVERY_MESSAGE,
} from '../src/auth/services/password-recovery.service';
import { TokenService } from '../src/auth/services/token.service';
import { PrismaService } from '../src/prisma/prisma.service';

const user = {
  id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  email: 'staff@example.com',
  firstName: 'Staff',
  lastName: 'Member',
  role: 'STAFF',
  permissions: [],
  mustChangePassword: false,
};
const resetToken = 'a'.repeat(64);

describe('Password recovery routes (HTTP)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const recovery = { request: jest.fn(), verify: jest.fn(), reset: jest.fn() };
  const auth = { getCurrentUser: jest.fn() };
  const database = { authSession: { findUnique: jest.fn() } };
  const trusted = 'http://localhost:3000';

  beforeAll(async () => {
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordRecoveryService)
      .useValue(recovery)
      .overrideProvider(AuthService)
      .useValue(auth)
      .overrideProvider(PrismaService)
      .useValue(database)
      .compile();
    app = fixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    recovery.request.mockResolvedValue({ message: RECOVERY_MESSAGE });
    recovery.verify.mockResolvedValue({
      resetToken,
      expiresAt: '2026-10-03T12:05:00.000Z',
    });
    recovery.reset.mockResolvedValue(undefined);
    auth.getCurrentUser.mockResolvedValue(user);
    database.authSession.findUnique.mockResolvedValue({
      userId: user.id,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: { status: 'ACTIVE' },
    });
  });
  afterAll(async () => app.close());

  it('accepts public OTP requests and normalizes the email', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .set('Origin', trusted)
      .send({ email: 'STAFF@EXAMPLE.COM' })
      .expect(202)
      .expect({ message: RECOVERY_MESSAGE });
    expect(recovery.request).toHaveBeenCalledWith({ email: user.email });
  });

  it('rejects malformed request data before the service', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .set('Origin', trusted)
      .send({ email: 'invalid' })
      .expect(400);
    expect(recovery.request).not.toHaveBeenCalled();
  });

  it('requires trusted origins on all recovery routes', async () => {
    for (const route of [
      'forgot-password',
      'verify-password-reset-otp',
      'reset-password',
    ])
      await request(app.getHttpServer())
        .post(`/api/v1/auth/${route}`)
        .set('Origin', 'https://attacker.example')
        .send({})
        .expect(403);
    expect(recovery.request).not.toHaveBeenCalled();
    expect(recovery.verify).not.toHaveBeenCalled();
    expect(recovery.reset).not.toHaveBeenCalled();
  });

  it('exchanges an OTP string including leading zeros for a reset token', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-password-reset-otp')
      .set('Origin', trusted)
      .send({ email: 'STAFF@EXAMPLE.COM', otp: '001234' })
      .expect(200)
      .expect({ resetToken, expiresAt: '2026-10-03T12:05:00.000Z' });
    expect(recovery.verify).toHaveBeenCalledWith({
      email: user.email,
      otp: '001234',
    });
  });

  it('rejects numeric OTPs and invalid reset credentials', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-password-reset-otp')
      .set('Origin', trusted)
      .send({ email: user.email, otp: 123456 })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .set('Origin', trusted)
      .send({ resetToken: 'short', newPassword: 'short' })
      .expect(400);
    expect(recovery.verify).not.toHaveBeenCalled();
    expect(recovery.reset).not.toHaveBeenCalled();
  });

  it('sets the new password and clears the refresh cookie without logging in', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .set('Origin', trusted)
      .send({ resetToken, newPassword: 'a-new-secure-password' })
      .expect(204);
    expect(response.headers['set-cookie']).toEqual(
      expect.arrayContaining([expect.stringContaining('munimuni_refresh=;')]),
    );
    expect(recovery.reset).toHaveBeenCalledWith(
      { resetToken, newPassword: 'a-new-secure-password' },
      expect.objectContaining({ ipAddress: expect.any(String) as unknown }),
    );
    expect(response.body).toEqual({});
  });

  it('preserves generic invalid credential errors', async () => {
    recovery.verify.mockRejectedValue(
      new BadRequestException(
        'Password recovery credential is invalid or expired',
      ),
    );
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-password-reset-otp')
      .set('Origin', trusted)
      .send({ email: user.email, otp: '000000' })
      .expect(400);
    expect(response.body).toMatchObject({
      message: 'Password recovery credential is invalid or expired',
    });
  });

  it('returns unavailable for every recovery route when disabled', async () => {
    const error = new ServiceUnavailableException(
      'Password recovery is unavailable',
    );
    recovery.request.mockRejectedValue(error);
    recovery.verify.mockRejectedValue(error);
    recovery.reset.mockRejectedValue(error);
    for (const [route, body] of [
      ['forgot-password', { email: user.email }],
      ['verify-password-reset-otp', { email: user.email, otp: '000000' }],
      ['reset-password', { resetToken, newPassword: 'a-new-secure-password' }],
    ] as const)
      await request(app.getHttpServer())
        .post(`/api/v1/auth/${route}`)
        .set('Origin', trusted)
        .send(body)
        .expect(503);
  });

  it('rejects an old access JWT immediately after its session is revoked', async () => {
    const token = await tokens.signAccessToken({
      sub: user.id,
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: user.role,
      permissions: [],
      mustChangePassword: false,
    });
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    database.authSession.findUnique.mockResolvedValue({
      userId: user.id,
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      user: { status: 'ACTIVE' },
    });
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    expect(auth.getCurrentUser).toHaveBeenCalledTimes(1);
  });

  it('applies IP throttling to OTP requests', async () => {
    let status = 0;
    for (let i = 0; i < 6; i++)
      status = (
        await request(app.getHttpServer())
          .post('/api/v1/auth/forgot-password')
          .set('Origin', trusted)
          .send({ email: user.email })
      ).status;
    expect(status).toBe(429);
  });
});
