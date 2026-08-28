import { validateEnvironment } from './environment.schema';

const databaseUrl = 'postgresql://user:password@example.neon.tech/database';
const accessSecret = 'a-secure-access-secret-with-32-characters';
const refreshSecret = 'a-different-refresh-secret-with-32-characters';

const validEnvironment = {
  NODE_ENV: 'test',
  DATABASE_URL: databaseUrl,
  JWT_ACCESS_SECRET: accessSecret,
  JWT_REFRESH_SECRET: refreshSecret,
  CLOUDINARY_CLOUD_NAME: 'test-cloud',
  CLOUDINARY_API_KEY: '123456789',
  CLOUDINARY_API_SECRET: 'test-cloudinary-secret',
};

describe('validateEnvironment', () => {
  it('coerces values and applies safe defaults', () => {
    const environment = validateEnvironment({
      ...validEnvironment,
      PORT: '4000',
      CORS_ORIGINS: 'https://app.example.com, https://admin.example.com',
      SWAGGER_ENABLED: 'false',
    });

    expect(environment.PORT).toBe(4000);
    expect(environment.CORS_ORIGINS).toEqual([
      'https://app.example.com',
      'https://admin.example.com',
    ]);
    expect(environment.SWAGGER_ENABLED).toBe(false);
    expect(environment.API_PREFIX).toBe('api/v1');
    expect(environment.RESERVATION_DEPOSIT_PERCENTAGE).toBe(50);
    expect(environment.RESERVATION_PAYMENT_WINDOW_HOURS).toBe(24);
  });

  it('rejects an invalid reservation deposit policy', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        RESERVATION_DEPOSIT_PERCENTAGE: '101',
      }),
    ).toThrow('RESERVATION_DEPOSIT_PERCENTAGE');
  });

  it('rejects a missing runtime database URL', () => {
    expect(() =>
      validateEnvironment({ ...validEnvironment, DATABASE_URL: undefined }),
    ).toThrow('Invalid environment configuration');
  });

  it('rejects using the same access and refresh secrets', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        JWT_REFRESH_SECRET: accessSecret,
      }),
    ).toThrow('Must be different from JWT_ACCESS_SECRET');
  });

  it.each([
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
  ] as const)('rejects a missing %s', (key) => {
    expect(() =>
      validateEnvironment({ ...validEnvironment, [key]: undefined }),
    ).toThrow(key);
  });

  it.each([
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
  ] as const)('rejects a blank %s', (key) => {
    expect(() =>
      validateEnvironment({ ...validEnvironment, [key]: '   ' }),
    ).toThrow(key);
  });
});
