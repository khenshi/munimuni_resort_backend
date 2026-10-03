import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuditModule } from '../audit/audit.module';
import { PasswordRecoveryService } from './services/password-recovery.service';
import { ResendEmailService } from './services/resend-email.service';
import { AuthSessionService } from './services/auth-session.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { TrustedOriginGuard } from './guards/trusted-origin.guard';
import { AuthCookieService } from './services/auth-cookie.service';
import { PasswordService } from './services/password.service';
import { TokenService } from './services/token.service';

@Module({
  imports: [JwtModule.register({}), AuditModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordRecoveryService,
    ResendEmailService,
    AuthSessionService,
    AuthCookieService,
    PasswordService,
    TokenService,
    JwtAuthGuard,
    PermissionsGuard,
    TrustedOriginGuard,
  ],
  exports: [JwtAuthGuard, PasswordService, PermissionsGuard],
})
export class AuthModule {}
