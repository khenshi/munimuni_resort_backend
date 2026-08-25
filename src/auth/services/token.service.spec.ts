import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { validateEnvironment } from '../../config/environment.schema';
import { TokenService } from './token.service';

const environment = validateEnvironment({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://user:password@example.neon.tech/database',
  JWT_ACCESS_SECRET: 'test-access-secret-with-at-least-32-characters',
  JWT_REFRESH_SECRET: 'test-refresh-secret-with-at-least-32-characters',
  JWT_ACCESS_TTL_SECONDS: '900',
  JWT_REFRESH_TTL_SECONDS: '604800',
  CLOUDINARY_CLOUD_NAME: 'test-cloud',
  CLOUDINARY_API_KEY: 'test-api-key',
  CLOUDINARY_API_SECRET: 'test-api-secret',
});

describe('TokenService', () => {
  const service = new TokenService(
    new JwtService(),
    new ConfigService(environment),
  );
  const userId = 'a397bdf8-32ec-4d98-a6a8-48d93564934c';
  const sessionId = 'd629857b-f83f-4a26-83c4-8da9ca947dc2';

  it('issues and verifies an access token with authorization claims', async () => {
    const token = await service.signAccessToken({
      sub: userId,
      sid: sessionId,
      type: 'access',
      role: 'ADMIN',
      permissions: ['users:read'],
      mustChangePassword: false,
    });

    await expect(service.verifyAccessToken(token)).resolves.toMatchObject({
      sub: userId,
      sid: sessionId,
      role: 'ADMIN',
    });
  });

  it('does not accept a refresh token as an access token', async () => {
    const token = await service.signRefreshToken({
      sub: userId,
      sid: sessionId,
      type: 'refresh',
    });

    await expect(service.verifyAccessToken(token)).rejects.toThrow(
      'Invalid or expired access token',
    );
  });

  it('hashes refresh tokens without storing their raw value', () => {
    const token = 'refresh-token-value';
    const hash = service.hashRefreshToken(token);

    expect(hash).not.toBe(token);
    expect(hash).toHaveLength(64);
  });
});
