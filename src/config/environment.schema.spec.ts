import { validateEnvironment } from './environment.schema';

const databaseUrl = 'postgresql://user:password@example.neon.tech/database';

describe('validateEnvironment', () => {
  it('coerces values and applies safe defaults', () => {
    const environment = validateEnvironment({
      NODE_ENV: 'test',
      PORT: '4000',
      CORS_ORIGINS: 'https://app.example.com, https://admin.example.com',
      SWAGGER_ENABLED: 'false',
      DATABASE_URL: databaseUrl,
      DIRECT_URL: databaseUrl,
    });

    expect(environment.PORT).toBe(4000);
    expect(environment.CORS_ORIGINS).toEqual([
      'https://app.example.com',
      'https://admin.example.com',
    ]);
    expect(environment.SWAGGER_ENABLED).toBe(false);
    expect(environment.API_PREFIX).toBe('api/v1');
  });

  it('rejects missing database URLs', () => {
    expect(() => validateEnvironment({ NODE_ENV: 'test' })).toThrow(
      'Invalid environment configuration',
    );
  });
});
