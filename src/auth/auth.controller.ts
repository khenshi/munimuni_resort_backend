import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { Throttle } from '@nestjs/throttler';
import {
  ApiForbiddenError,
  ApiProtectedErrors,
  ApiRateLimitError,
  ApiServiceUnavailableError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  AUTH_RESPONSE_EXAMPLE,
  CURRENT_USER_EXAMPLE,
} from '../common/http/swagger-success.examples';
import {
  AllowForcedPasswordChange,
  CurrentUser,
  Public,
} from './decorators/auth.decorators';
import {
  ForgotPasswordDto,
  ForgotPasswordResponseDto,
  VerifyPasswordResetOtpDto,
  PasswordResetTokenResponseDto,
  ResetPasswordDto,
  AuthResponseDto,
  ChangePasswordDto,
  CurrentUserDto,
  LoginDto,
  UpdateOwnProfileDto,
} from './dto/auth.dto';
import {
  PasswordRecoveryService,
  RECOVERY_MESSAGE,
} from './services/password-recovery.service';
import { AuthService } from './auth.service';
import type { AccessTokenPayload, SessionContext } from './auth.types';
import { TrustedOriginGuard } from './guards/trusted-origin.guard';
import { AuthCookieService } from './services/auth-cookie.service';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: AuthCookieService,
    private readonly recovery: PasswordRecoveryService,
  ) {}

  @Public()
  @UseGuards(TrustedOriginGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Request a staff password recovery email OTP',
    description:
      'Returns the same confirmation for unknown, suspended, limited accounts and failed email delivery. Codes expire in 10 minutes; resend cooldown is 60 seconds.',
  })
  @ApiValidationError()
  @ApiForbiddenError('Request origin is not trusted')
  @ApiRateLimitError()
  @ApiServiceUnavailableError('Password recovery is unavailable')
  @ApiSuccessExample(
    ForgotPasswordResponseDto,
    { message: RECOVERY_MESSAGE },
    HttpStatus.ACCEPTED,
  )
  @ZodResponse({ status: HttpStatus.ACCEPTED, type: ForgotPasswordResponseDto })
  forgotPassword(
    @Body() dto: ForgotPasswordDto,
  ): Promise<ForgotPasswordResponseDto> {
    return this.recovery.request(dto);
  }

  @Public()
  @UseGuards(TrustedOriginGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('verify-password-reset-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Exchange an email OTP for a single-use password reset token',
    description:
      'OTP verification consumes the code. Reset tokens expire in five minutes. At most five incorrect code attempts per account per hour.',
  })
  @ApiValidationError()
  @ApiForbiddenError('Request origin is not trusted')
  @ApiRateLimitError()
  @ApiServiceUnavailableError('Password recovery is unavailable')
  @ApiSuccessExample(PasswordResetTokenResponseDto, {
    resetToken: 'a'.repeat(64),
    expiresAt: '2026-10-03T12:05:00.000Z',
  })
  @ZodResponse({ status: HttpStatus.OK, type: PasswordResetTokenResponseDto })
  verifyPasswordResetOtp(
    @Body() dto: VerifyPasswordResetOtpDto,
  ): Promise<PasswordResetTokenResponseDto> {
    return this.recovery.verify(dto);
  }

  @Public()
  @UseGuards(TrustedOriginGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Set a new password using an OTP-verified reset token',
    description:
      'Consumes the token, clears forced password change, and revokes all sessions. Sign in again afterward.',
  })
  @ApiValidationError()
  @ApiForbiddenError('Request origin is not trusted')
  @ApiRateLimitError()
  @ApiServiceUnavailableError('Password recovery is unavailable')
  @ApiNoContentResponse()
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.recovery.reset(dto, this.sessionContext(request));
    this.cookies.clear(response);
  }

  @Public()
  @UseGuards(TrustedOriginGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate a staff account' })
  @ApiValidationError()
  @ApiUnauthorizedError('Invalid email or password')
  @ApiForbiddenError('Request origin is not trusted')
  @ApiRateLimitError()
  @ApiSuccessExample(AuthResponseDto, AUTH_RESPONSE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: AuthResponseDto })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponseDto> {
    const result = await this.auth.login(dto, this.sessionContext(request));
    this.cookies.set(response, result.refreshToken);
    return result.response;
  }

  @Public()
  @UseGuards(TrustedOriginGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rotate the refresh token and issue a new access token',
  })
  @ApiUnauthorizedError('Invalid or expired refresh session')
  @ApiForbiddenError('Request origin is not trusted')
  @ApiRateLimitError()
  @ApiSuccessExample(AuthResponseDto, AUTH_RESPONSE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: AuthResponseDto })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponseDto> {
    const result = await this.auth.refresh(this.cookies.read(request));
    this.cookies.set(response, result.refreshToken);
    return result.response;
  }

  @Public()
  @UseGuards(TrustedOriginGuard)
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke the current refresh session' })
  @ApiForbiddenError('Request origin is not trusted')
  @ApiRateLimitError()
  @ApiNoContentResponse()
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(
      this.cookies.read(request),
      this.sessionContext(request),
    );
    this.cookies.clear(response);
  }

  @AllowForcedPasswordChange()
  @ApiBearerAuth()
  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Revoke every refresh session for the current user',
  })
  @ApiProtectedErrors()
  @ApiNoContentResponse()
  async logoutAll(
    @CurrentUser() user: AccessTokenPayload,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logoutAll(user.sub, this.sessionContext(request));
    this.cookies.clear(response);
  }

  @AllowForcedPasswordChange()
  @ApiBearerAuth()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Change the current password and revoke all sessions',
  })
  @ApiProtectedErrors()
  @ApiValidationError()
  @ApiNoContentResponse()
  async changePassword(
    @CurrentUser() user: AccessTokenPayload,
    @Body() dto: ChangePasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.changePassword(user.sub, dto, this.sessionContext(request));
    this.cookies.clear(response);
  }

  @AllowForcedPasswordChange()
  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'Return the current staff identity' })
  @ApiProtectedErrors()
  @ApiSuccessExample(CurrentUserDto, CURRENT_USER_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: CurrentUserDto })
  getCurrentUser(
    @CurrentUser() user: AccessTokenPayload,
  ): Promise<CurrentUserDto> {
    return this.auth.getCurrentUser(user.sub);
  }

  @ApiBearerAuth()
  @Patch('me')
  @ApiOperation({ summary: 'Update the current staff profile' })
  @ApiProtectedErrors()
  @ApiValidationError()
  @ApiSuccessExample(CurrentUserDto, CURRENT_USER_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: CurrentUserDto })
  updateOwnProfile(
    @CurrentUser() user: AccessTokenPayload,
    @Body() dto: UpdateOwnProfileDto,
    @Req() request: Request,
  ): Promise<CurrentUserDto> {
    return this.auth.updateOwnProfile(
      user.sub,
      dto,
      this.sessionContext(request),
    );
  }

  private sessionContext(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
