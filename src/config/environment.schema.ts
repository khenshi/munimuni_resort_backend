import { z } from 'zod';
import { isAbsolute } from 'node:path';
import { databaseProviderSchema } from './database-provider.schema';
import { emailProviderSchema } from './email-provider.schema';
import { isSupportedMediaUrl } from '../media/media-url';

const booleanFromEnvironment = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const positiveInteger = z.coerce.number().int().positive();
const secret = z.string().min(32);
const postgresUrl = z.url().refine(
  (value) => {
    const protocol = new URL(value).protocol;
    return protocol === 'postgres:' || protocol === 'postgresql:';
  },
  { message: 'Must be a PostgreSQL connection URL' },
);

export const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    APP_NAME: z.string().trim().min(1).default('munimuni-backend'),
    HOST: z.string().trim().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    API_PREFIX: z.string().trim().min(1).default('api/v1'),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3000')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.url()).min(1)),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    SWAGGER_ENABLED: booleanFromEnvironment.default(false),
    THROTTLE_TTL_MS: positiveInteger.default(60_000),
    THROTTLE_LIMIT: positiveInteger.default(100),
    CACHE_ENABLED: booleanFromEnvironment.default(false),
    CACHE_REDIS_URL: z
      .url()
      .refine(
        (value) => ['redis:', 'rediss:'].includes(new URL(value).protocol),
        { message: 'Must be a Redis connection URL' },
      )
      .optional(),
    CACHE_NAMESPACE: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .default('munimuni'),
    CACHE_TIMEOUT_MS: z.coerce.number().int().min(10).max(1000).default(200),
    CACHE_MAX_ENTRIES: z.coerce.number().int().min(1).max(10000).default(1000),
    CACHE_MAX_PAYLOAD_BYTES: z.coerce
      .number()
      .int()
      .min(1024)
      .max(1048576)
      .default(262144),
    CACHE_MAX_IN_FLIGHT: z.coerce.number().int().min(1).max(1000).default(100),
    MEDIA_PROVIDER: z.enum(['cloudinary', 'local']).default('cloudinary'),
    LOCAL_MEDIA_DIRECTORY: z.string().trim().min(1).optional(),
    LOCAL_MEDIA_PUBLIC_ORIGIN: z
      .url()
      .refine(
        (value) => {
          if (!isSupportedMediaUrl(value)) return false;
          const url = new URL(value);
          return (
            isSupportedMediaUrl(value) &&
            !url.username &&
            !url.password &&
            url.pathname === '/' &&
            !url.search &&
            !url.hash &&
            value === url.origin
          );
        },
        {
          message:
            'Must be an HTTPS origin or HTTP loopback origin without a path',
        },
      )
      .optional(),
    LOCAL_MEDIA_SIGNING_SECRET: secret.optional(),
    CLOUDINARY_CLOUD_NAME: z.string().trim().optional(),
    CLOUDINARY_API_KEY: z.string().trim().optional(),
    CLOUDINARY_API_SECRET: z.string().trim().optional(),
    DATABASE_PROVIDER: databaseProviderSchema,
    DATABASE_URL: postgresUrl,
    NOTIFICATIONS_ENABLED: booleanFromEnvironment.default(false),
    EMAIL_PROVIDER: emailProviderSchema,
    NOTIFICATION_EMAIL_ENABLED: booleanFromEnvironment.default(false),
    NOTIFICATION_WORKER_ENABLED: booleanFromEnvironment.default(false),
    BOOKING_CHANGES_ENABLED: booleanFromEnvironment.default(false),
    BOOKING_MANAGEMENT_SECRET: secret.optional(),
    PASSWORD_RECOVERY_ENABLED: booleanFromEnvironment.default(false),
    RESEND_API_KEY: z.string().trim().min(1).optional(),
    RESEND_FROM_EMAIL: z.email().optional(),
    PASSWORD_RECOVERY_SECRET: secret.optional(),
    JWT_ACCESS_SECRET: secret,
    JWT_REFRESH_SECRET: secret,
    JWT_ACCESS_TTL_SECONDS: positiveInteger.default(900),
    JWT_REFRESH_TTL_SECONDS: positiveInteger.default(604_800),
    JWT_ISSUER: z.string().trim().min(1).default('munimuni-backend'),
    JWT_AUDIENCE: z.string().trim().min(1).default('munimuni-resort-app'),
    AUTH_COOKIE_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/)
      .default('munimuni_refresh'),
    AUTH_COOKIE_SECURE: booleanFromEnvironment.default(true),
    AUTH_COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('lax'),
  })
  .superRefine((environment, context) => {
    if (environment.EMAIL_PROVIDER === 'disabled') {
      for (const key of [
        'PASSWORD_RECOVERY_ENABLED',
        'NOTIFICATION_EMAIL_ENABLED',
        'NOTIFICATION_WORKER_ENABLED',
      ] as const) {
        if (environment[key])
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Requires EMAIL_PROVIDER=resend',
          });
      }
    }
    if (environment.MEDIA_PROVIDER === 'cloudinary') {
      for (const key of [
        'CLOUDINARY_CLOUD_NAME',
        'CLOUDINARY_API_KEY',
        'CLOUDINARY_API_SECRET',
      ] as const) {
        if (!environment[key])
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required when Cloudinary media is enabled',
          });
      }
    } else {
      for (const key of [
        'LOCAL_MEDIA_DIRECTORY',
        'LOCAL_MEDIA_PUBLIC_ORIGIN',
        'LOCAL_MEDIA_SIGNING_SECRET',
      ] as const) {
        if (!environment[key])
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required when local media is enabled',
          });
      }
      if (
        environment.LOCAL_MEDIA_DIRECTORY &&
        !isAbsolute(environment.LOCAL_MEDIA_DIRECTORY)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['LOCAL_MEDIA_DIRECTORY'],
          message: 'Must be an absolute path',
        });
      }
      if (
        [
          environment.JWT_ACCESS_SECRET,
          environment.JWT_REFRESH_SECRET,
          environment.PASSWORD_RECOVERY_SECRET,
          environment.BOOKING_MANAGEMENT_SECRET,
        ].includes(environment.LOCAL_MEDIA_SIGNING_SECRET)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['LOCAL_MEDIA_SIGNING_SECRET'],
          message:
            'Must differ from authentication, recovery, and booking secrets',
        });
      }
    }
    if (environment.CACHE_ENABLED) {
      if (!environment.CACHE_REDIS_URL)
        context.addIssue({
          code: 'custom',
          path: ['CACHE_REDIS_URL'],
          message: 'Required when caching is enabled',
        });
      else if (
        environment.NODE_ENV === 'production' &&
        !environment.CACHE_REDIS_URL.startsWith('rediss://')
      )
        context.addIssue({
          code: 'custom',
          path: ['CACHE_REDIS_URL'],
          message: 'Production caching requires TLS (rediss://)',
        });
    }
    if (environment.BOOKING_CHANGES_ENABLED) {
      if (!environment.BOOKING_MANAGEMENT_SECRET)
        context.addIssue({
          code: 'custom',
          path: ['BOOKING_MANAGEMENT_SECRET'],
          message: 'Required when booking changes are enabled',
        });
      if (environment.EMAIL_PROVIDER === 'resend') {
        for (const key of [
          'RESEND_API_KEY',
          'RESEND_FROM_EMAIL',
          'NOTIFICATIONS_ENABLED',
          'NOTIFICATION_EMAIL_ENABLED',
        ] as const) {
          if (!environment[key])
            context.addIssue({
              code: 'custom',
              path: [key],
              message: 'Required when booking changes use email delivery',
            });
        }
      }
      if (
        [
          environment.JWT_ACCESS_SECRET,
          environment.JWT_REFRESH_SECRET,
          environment.PASSWORD_RECOVERY_SECRET,
        ].includes(environment.BOOKING_MANAGEMENT_SECRET)
      )
        context.addIssue({
          code: 'custom',
          path: ['BOOKING_MANAGEMENT_SECRET'],
          message: 'Must differ from authentication and recovery secrets',
        });
    }
    if (environment.NOTIFICATION_EMAIL_ENABLED) {
      for (const key of ['RESEND_API_KEY', 'RESEND_FROM_EMAIL'] as const) {
        if (!environment[key])
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required when notification email is enabled',
          });
      }
    }
    if (
      (environment.NOTIFICATION_EMAIL_ENABLED ||
        environment.NOTIFICATION_WORKER_ENABLED) &&
      !environment.NOTIFICATIONS_ENABLED
    ) {
      context.addIssue({
        code: 'custom',
        path: ['NOTIFICATIONS_ENABLED'],
        message: 'Required when notification delivery is enabled',
      });
    }
    if (
      environment.NOTIFICATION_WORKER_ENABLED &&
      !environment.NOTIFICATION_EMAIL_ENABLED
    ) {
      context.addIssue({
        code: 'custom',
        path: ['NOTIFICATION_EMAIL_ENABLED'],
        message: 'Required when the notification worker is enabled',
      });
    }
    if (environment.PASSWORD_RECOVERY_ENABLED) {
      for (const key of [
        'RESEND_API_KEY',
        'RESEND_FROM_EMAIL',
        'PASSWORD_RECOVERY_SECRET',
      ] as const) {
        if (!environment[key])
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required when password recovery is enabled',
          });
      }
    }
    if (
      environment.PASSWORD_RECOVERY_SECRET &&
      [environment.JWT_ACCESS_SECRET, environment.JWT_REFRESH_SECRET].includes(
        environment.PASSWORD_RECOVERY_SECRET,
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['PASSWORD_RECOVERY_SECRET'],
        message: 'Must be different from JWT secrets',
      });
    }
    if (environment.JWT_ACCESS_SECRET === environment.JWT_REFRESH_SECRET) {
      context.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'Must be different from JWT_ACCESS_SECRET',
      });
    }

    if (
      environment.AUTH_COOKIE_SAME_SITE === 'none' &&
      !environment.AUTH_COOKIE_SECURE
    ) {
      context.addIssue({
        code: 'custom',
        path: ['AUTH_COOKIE_SECURE'],
        message: 'Must be true when AUTH_COOKIE_SAME_SITE is none',
      });
    }
  });

export type Environment = z.infer<typeof environmentSchema>;

export function validateEnvironment(
  config: Record<string, unknown>,
): Environment {
  const result = environmentSchema.safeParse(config);

  if (!result.success) {
    throw new Error(
      `Invalid environment configuration: ${z.prettifyError(result.error)}`,
    );
  }

  return result.data;
}
