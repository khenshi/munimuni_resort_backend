import { Body, Controller, Get, HttpStatus, Patch, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import {
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  ResortSettingsResponseDto,
  UpdateResortSettingsDto,
} from './dto/settings.dto';
import { SettingsService } from './settings.service';

const SETTINGS_EXAMPLE = {
  bookingChangeFee: '0.00',
  bookingCancellationFee: '0.00',
  bookingChangeCutoffDays: 0,
  bookingCancellationCutoffDays: 0,
  bookingChangePaymentWindowMinutes: 30,
  checkoutHoldMinutes: 10,
  dayTourDailyCapacity: 100,
  overnightCheckInTime: '14:00',
  overnightCheckOutTime: '12:00',
  dayTourCheckInTime: '08:00',
  dayTourCheckOutTime: '17:00',
  rentalOpeningTime: '06:00',
  rentalCutoffTime: '17:00',
  reservationDownpaymentPercentage: 50,
  updatedAt: '2026-08-29T00:00:00.000Z',
};

@ApiTags('Settings')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @RequirePermissions('settings:read')
  @ApiOperation({ summary: 'View resort operational settings' })
  @ApiSuccessExample(ResortSettingsResponseDto, SETTINGS_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: ResortSettingsResponseDto })
  findOne(): Promise<ResortSettingsResponseDto> {
    return this.settings.findOne();
  }

  @Patch()
  @RequirePermissions('settings:update')
  @ApiOperation({ summary: 'Update resort operational settings' })
  @ApiValidationError()
  @ApiSuccessExample(ResortSettingsResponseDto, SETTINGS_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: ResortSettingsResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: UpdateResortSettingsDto,
    @Req() request: Request,
  ): Promise<ResortSettingsResponseDto> {
    return this.settings.update(actor, dto, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
