import { validateEnvironment } from './environment.schema';

const databaseUrl = 'postgresql://user:password@example.neon.tech/database';
const accessSecret = 'a-secure-access-secret-with-32-characters';
const refreshSecret = 'a-different-refresh-secret-with-32-characters';

describe('validateEnvironment', () => {
  it('coerces values and applies safe defaults', () => {
    const environment = validateEnvironment({
      NODE_ENV: 'test',
      PORT: '4000',
      CORS_ORIGINS: 'https://app.example.com, https://admin.example.com',
      SWAGGER_ENABLED: 'false',
      DATABASE_URL: databaseUrl,
      JWT_ACCESS_SECRET: accessSecret,
      JWT_REFRESH_SECRET: refreshSecret,
    });

    expect(environment.PORT).toBe(4000);
    expect(environment.CORS_ORIGINS).toEqual([
      'https://app.example.com',
      'https://admin.example.com',
    ]);
    expect(environment.SWAGGER_ENABLED).toBe(false);
    expect(environment.API_PREFIX).toBe('api/v1');
  });

  it('rejects a missing runtime database URL', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        JWT_ACCESS_SECRET: accessSecret,
        JWT_REFRESH_SECRET: refreshSecret,
      }),
    ).toThrow('Invalid environment configuration');
  });

  it('rejects using the same access and refresh secrets', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        DATABASE_URL: databaseUrl,
        JWT_ACCESS_SECRET: accessSecret,
        JWT_REFRESH_SECRET: accessSecret,
      }),
    ).toThrow('Must be different from JWT_ACCESS_SECRET');
  });
});
