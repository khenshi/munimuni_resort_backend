import { RevenueModule } from './revenue/revenue.module';
import { NotificationsModule } from './notifications/notifications.module';
import { HrisModule } from './hris/hris.module';
import { Module } from '@nestjs/common';
import { AccommodationsModule } from './accommodations/accommodations.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { AuthModule } from './auth/auth.module';
import { AuditModule } from './audit/audit.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { PermissionsGuard } from './auth/guards/permissions.guard';
import { Environment, validateEnvironment } from './config/environment.schema';
import { HealthModule } from './health/health.module';
import { GuestsModule } from './guests/guests.module';
import { EquipmentRentalsModule } from './equipment-rentals/equipment-rentals.module';
import { EquipmentModule } from './equipment/equipment.module';
import { PermissionsModule } from './permissions/permissions.module';
import { PackagesModule } from './packages/packages.module';
import { VouchersModule } from './vouchers/vouchers.module';
import { PrismaModule } from './prisma/prisma.module';
import { RolesModule } from './roles/roles.module';
import { ReservationsModule } from './reservations/reservations.module';
import { UsersModule } from './users/users.module';
import { PaymentsModule } from './payments/payments.module';
import { SettingsModule } from './settings/settings.module';
import { BookingExtrasModule } from './booking-extras/booking-extras.module';
import { BookingDateBlocksModule } from './booking-date-blocks/booking-date-blocks.module';
import { HousekeepingModule } from './housekeeping/housekeeping.module';
import { HousekeepingInventoryModule } from './housekeeping-inventory/housekeeping-inventory.module';
import {
  redactPrivateMediaUrl,
  serializeMediaRequest,
} from './media/media-url';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnvironment,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>) => ({
        pinoHttp: {
          level: config.getOrThrow('LOG_LEVEL', { infer: true }),
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.body.email',
              'req.body.otp',
              'req.body.resetToken',
              'req.body.previewToken',
              'req.body.managementToken',
              'req.body.password',
              'req.body.currentPassword',
              'req.body.newPassword',
              'req.body.temporaryPassword',
              'req.query.signature',
              'req.query.expires',
            ],
            censor: '[Redacted]',
          },
          serializers: {
            req: serializeMediaRequest,
          },
          customSuccessMessage: (req, res, responseTime) =>
            `${req.method} ${redactPrivateMediaUrl(req.url)} → ${res.statusCode} (${responseTime}ms)`,
          customErrorMessage: (req, res, error) =>
            `${req.method} ${redactPrivateMediaUrl(req.url)} → ${res.statusCode}: ${error.message}`,
          transport:
            config.getOrThrow('NODE_ENV', { infer: true }) === 'development'
              ? {
                  target: 'pino-pretty',
                  options: {
                    colorize: true,
                    translateTime: 'HH:MM:ss.l',
                    ignore: 'pid,hostname,req,res,responseTime',
                  },
                }
              : undefined,
        },
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>) => ({
        throttlers: [
          {
            ttl: config.getOrThrow('THROTTLE_TTL_MS', { infer: true }),
            limit: config.getOrThrow('THROTTLE_LIMIT', { infer: true }),
          },
        ],
      }),
    }),
    PrismaModule,
    RevenueModule,
    NotificationsModule,
    HrisModule,
    BookingExtrasModule,
    BookingDateBlocksModule,
    HousekeepingModule,
    HousekeepingInventoryModule,
    AccommodationsModule,
    EquipmentModule,
    EquipmentRentalsModule,
    AuditModule,
    AuthModule,
    HealthModule,
    GuestsModule,
    PermissionsModule,
    PackagesModule,
    VouchersModule,
    PaymentsModule,
    ReservationsModule,
    SettingsModule,
    UsersModule,
    RolesModule,
  ],
  providers: [
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useExisting: PermissionsGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
  ],
})
export class AppModule {}
