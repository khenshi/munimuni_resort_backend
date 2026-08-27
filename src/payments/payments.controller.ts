import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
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
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  PaymentHistoryResponseDto,
  PaymentReservationIdParamsDto,
  RecordPaymentDto,
  RecordPaymentResponseDto,
} from './dto/payments.dto';
import {
  PAYMENT_HISTORY_EXAMPLE,
  RECORD_PAYMENT_EXAMPLE,
} from './payments.examples';
import { PaymentsService } from './payments.service';

@ApiTags('Payments')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('reservations/:id/payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @RequirePermissions('payments:read')
  @ApiOperation({ summary: 'View reservation payment history and balance' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiSuccessExample(PaymentHistoryResponseDto, PAYMENT_HISTORY_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: PaymentHistoryResponseDto })
  findHistory(@Param() params: PaymentReservationIdParamsDto) {
    return this.payments.findHistory(params.id);
  }

  @Post()
  @RequirePermissions('payments:create')
  @ApiOperation({ summary: 'Record a reservation payment' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiConflictError('Payment exceeds the reservation balance')
  @ApiSuccessExample(
    RecordPaymentResponseDto,
    RECORD_PAYMENT_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: RecordPaymentResponseDto })
  record(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PaymentReservationIdParamsDto,
    @Body() dto: RecordPaymentDto,
    @Req() request: Request,
  ) {
    return this.payments.record(actor, params.id, dto, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
