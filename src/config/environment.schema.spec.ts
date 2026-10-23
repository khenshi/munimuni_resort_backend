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
    expect(environment.DATABASE_PROVIDER).toBe('neon');
    expect(environment.EMAIL_PROVIDER).toBe('resend');
  });

  it('accepts the standard PostgreSQL provider for local database connections', () => {
    expect(
      validateEnvironment({
        ...validEnvironment,
        DATABASE_PROVIDER: 'postgres',
        DATABASE_URL: 'postgresql://user:password@localhost:5432/munimuni',
      }).DATABASE_PROVIDER,
    ).toBe('postgres');
  });

  it.each(['', 'sqlite', 'POSTGRES'])(
    'rejects database provider %j',
    (provider) => {
      expect(() =>
        validateEnvironment({
          ...validEnvironment,
          DATABASE_PROVIDER: provider,
        }),
      ).toThrow('DATABASE_PROVIDER');
    },
  );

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
  it('keeps recovery disabled unless explicitly enabled', () => {
    expect(
      validateEnvironment(validEnvironment).PASSWORD_RECOVERY_ENABLED,
    ).toBe(false);
  });

  it('requires recovery credentials only when enabled', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        PASSWORD_RECOVERY_ENABLED: 'true',
      }),
    ).toThrow('Required when password recovery is enabled');
    expect(
      validateEnvironment({
        ...validEnvironment,
        PASSWORD_RECOVERY_ENABLED: 'true',
        RESEND_API_KEY: 'test-key',
        RESEND_FROM_EMAIL: 'security@example.com',
        PASSWORD_RECOVERY_SECRET:
          'a-distinct-recovery-secret-with-32-characters',
      }).PASSWORD_RECOVERY_ENABLED,
    ).toBe(true);
  });

  it.each([accessSecret, refreshSecret])(
    'rejects reuse of a JWT secret for OTP hashing',
    (secret) => {
      expect(() =>
        validateEnvironment({
          ...validEnvironment,
          PASSWORD_RECOVERY_SECRET: secret,
        }),
      ).toThrow('Must be different from JWT secrets');
    },
  );

  it('rejects an invalid sender and a short recovery secret', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        RESEND_FROM_EMAIL: 'not-an-email',
      }),
    ).toThrow('RESEND_FROM_EMAIL');
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        PASSWORD_RECOVERY_SECRET: 'short',
      }),
    ).toThrow('PASSWORD_RECOVERY_SECRET');
  });
});

describe('notification configuration', () => {
  it('defaults notification features to disabled', () => {
    const environment = validateEnvironment(validEnvironment);
    expect(environment.NOTIFICATIONS_ENABLED).toBe(false);
    expect(environment.NOTIFICATION_EMAIL_ENABLED).toBe(false);
    expect(environment.NOTIFICATION_WORKER_ENABLED).toBe(false);
  });
  it('enables staff inbox without email-provider credentials', () => {
    expect(
      validateEnvironment({
        ...validEnvironment,
        NOTIFICATIONS_ENABLED: 'true',
      }).NOTIFICATIONS_ENABLED,
    ).toBe(true);
  });
  it.each(['RESEND_API_KEY', 'RESEND_FROM_EMAIL'])(
    'requires %s for guest emails',
    (key) => {
      expect(() =>
        validateEnvironment({
          ...validEnvironment,
          NOTIFICATIONS_ENABLED: 'true',
          NOTIFICATION_EMAIL_ENABLED: 'true',
          RESEND_API_KEY: 'test-key',
          RESEND_FROM_EMAIL: 'sender@example.com',
          [key]: undefined,
        }),
      ).toThrow(key);
    },
  );
  it('requires email delivery and notification capture before enabling the worker', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        NOTIFICATION_WORKER_ENABLED: 'true',
      }),
    ).toThrow('NOTIFICATIONS_ENABLED');
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        NOTIFICATIONS_ENABLED: 'true',
        NOTIFICATION_WORKER_ENABLED: 'true',
      }),
    ).toThrow('NOTIFICATION_EMAIL_ENABLED');
  });
  it('requires a distinct management secret when booking changes are enabled', () => {
    const enabled = {
      ...validEnvironment,
      BOOKING_CHANGES_ENABLED: 'true',
      BOOKING_MANAGEMENT_SECRET:
        'dedicated-booking-secret-with-at-least-32-characters',
      NOTIFICATIONS_ENABLED: 'true',
      NOTIFICATION_EMAIL_ENABLED: 'true',
      RESEND_API_KEY: 'fake-api-key',
      RESEND_FROM_EMAIL: 'sender@example.com',
    };
    expect(validateEnvironment(enabled).BOOKING_CHANGES_ENABLED).toBe(true);
    expect(() =>
      validateEnvironment({
        ...enabled,
        BOOKING_MANAGEMENT_SECRET: accessSecret,
      }),
    ).toThrow();
    expect(
      validateEnvironment({
        ...enabled,
        EMAIL_PROVIDER: 'disabled',
        NOTIFICATIONS_ENABLED: 'false',
        NOTIFICATION_EMAIL_ENABLED: 'false',
      }).BOOKING_CHANGES_ENABLED,
    ).toBe(true);
    expect(() =>
      validateEnvironment({
        ...enabled,
        RESEND_API_KEY: undefined,
      }),
    ).toThrow('RESEND_API_KEY');
  });
});

describe('catalog cache configuration', () => {
  it('defaults to disabled with bounded cache limits', () => {
    const config = validateEnvironment(validEnvironment);
    expect(config.CACHE_ENABLED).toBe(false);
    expect(config.CACHE_MAX_ENTRIES).toBe(1000);
    expect(config.CACHE_TIMEOUT_MS).toBe(200);
  });
  it('requires a valid Redis URL when enabled and TLS in production', () => {
    expect(() =>
      validateEnvironment({ ...validEnvironment, CACHE_ENABLED: 'true' }),
    ).toThrow('CACHE_REDIS_URL');
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        CACHE_REDIS_URL: 'https://example.com',
      }),
    ).toThrow('Redis connection URL');
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        NODE_ENV: 'production',
        CACHE_ENABLED: 'true',
        CACHE_REDIS_URL: 'redis://localhost:6379',
      }),
    ).toThrow('TLS');
    expect(
      validateEnvironment({
        ...validEnvironment,
        NODE_ENV: 'production',
        CACHE_ENABLED: 'true',
        CACHE_REDIS_URL: 'rediss://example.com:6379',
      }).CACHE_ENABLED,
    ).toBe(true);
  });
  it.each([
    { CACHE_TIMEOUT_MS: 0 },
    { CACHE_TIMEOUT_MS: 1001 },
    { CACHE_MAX_ENTRIES: 10001 },
    { CACHE_MAX_IN_FLIGHT: 0 },
    { CACHE_MAX_PAYLOAD_BYTES: 1048577 },
    { CACHE_NAMESPACE: 'bad:{namespace}' },
  ])('rejects unsafe limits or namespace %j', (override) => {
    expect(() =>
      validateEnvironment({ ...validEnvironment, ...override }),
    ).toThrow('Invalid environment');
  });
});

describe('local media configuration', () => {
  const local = {
    ...validEnvironment,
    MEDIA_PROVIDER: 'local',
    LOCAL_MEDIA_DIRECTORY: '/var/lib/munimuni/media',
    LOCAL_MEDIA_PUBLIC_ORIGIN: 'http://localhost:3001',
    LOCAL_MEDIA_SIGNING_SECRET:
      'dedicated-local-media-signing-secret-with-32-characters',
    CLOUDINARY_CLOUD_NAME: undefined,
    CLOUDINARY_API_KEY: undefined,
    CLOUDINARY_API_SECRET: undefined,
  };

  it('preserves Cloudinary by default and accepts local storage without cloud credentials', () => {
    expect(validateEnvironment(validEnvironment).MEDIA_PROVIDER).toBe(
      'cloudinary',
    );
    expect(validateEnvironment(local).MEDIA_PROVIDER).toBe('local');
  });

  it.each([
    'LOCAL_MEDIA_DIRECTORY',
    'LOCAL_MEDIA_PUBLIC_ORIGIN',
    'LOCAL_MEDIA_SIGNING_SECRET',
  ])('requires %s for local storage', (key) => {
    expect(() => validateEnvironment({ ...local, [key]: undefined })).toThrow(
      key,
    );
  });

  it('rejects relative storage paths and authentication signing-key reuse', () => {
    expect(() =>
      validateEnvironment({ ...local, LOCAL_MEDIA_DIRECTORY: './media' }),
    ).toThrow('absolute path');
    expect(() =>
      validateEnvironment({
        ...local,
        LOCAL_MEDIA_SIGNING_SECRET: accessSecret,
      }),
    ).toThrow('Must differ');
  });

  it.each([
    'not-a-url',
    'http://remote.example',
    'http://localhost:3001/path',
    'http://localhost:3001?query=1',
    'http://user:password@localhost:3001',
    'http://localhost:3001/#hash',
  ])('rejects unsafe local origin %s', (origin) => {
    expect(() =>
      validateEnvironment({ ...local, LOCAL_MEDIA_PUBLIC_ORIGIN: origin }),
    ).toThrow('LOCAL_MEDIA_PUBLIC_ORIGIN');
  });
});

describe('disabled email configuration', () => {
  it('accepts disabled email delivery when email-dependent features are off', () => {
    expect(
      validateEnvironment({
        ...validEnvironment,
        EMAIL_PROVIDER: 'disabled',
      }).EMAIL_PROVIDER,
    ).toBe('disabled');
  });

  it.each([
    'PASSWORD_RECOVERY_ENABLED',
    'NOTIFICATION_EMAIL_ENABLED',
    'NOTIFICATION_WORKER_ENABLED',
  ] as const)('rejects %s when email delivery is disabled', (key) => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        EMAIL_PROVIDER: 'disabled',
        [key]: 'true',
      }),
    ).toThrow(key);
  });
});
