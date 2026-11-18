import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import {
  BookingChangeParamsDto,
  StaffBookingChangeResponseDto,
} from '../booking-management/dto/booking-management.dto';
import { RecordBookingChangePaymentDto } from './dto/payments.dto';
import { BOOKING_CHANGE_PAYMENT_EXAMPLE } from './payments.examples';
import { PaymentsService } from './payments.service';

@ApiTags('Booking Change Payments')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Booking change not found')
@ApiConflictError('Booking change payment is stale or ineligible')
@Controller('booking-change-requests')
export class BookingChangePaymentController {
  constructor(private readonly payments: PaymentsService) {}

  @Post(':id/payment')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payments:create')
  @ApiOperation({
    summary: 'Record and finalize a staff booking-change payment',
  })
  @ApiBody({
    type: RecordBookingChangePaymentDto,
    examples: { payment: { value: BOOKING_CHANGE_PAYMENT_EXAMPLE } },
  })
  @ZodResponse({ status: HttpStatus.OK, type: StaffBookingChangeResponseDto })
  record(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: BookingChangeParamsDto,
    @Body() dto: RecordBookingChangePaymentDto,
    @Req() request: Request,
  ) {
    return this.payments.recordBookingChangePayment(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
