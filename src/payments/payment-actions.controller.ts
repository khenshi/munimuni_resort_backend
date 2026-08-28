import {
  Body,
  Controller,
  HttpCode,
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
  FinancialRecordIdParamsDto,
  PaymentMutationResponseDto,
  RecordRefundDto,
  VoidFinancialRecordDto,
} from './dto/payments.dto';
import {
  REFUND_MUTATION_EXAMPLE,
  VOID_PAYMENT_EXAMPLE,
  VOID_REFUND_EXAMPLE,
} from './payments.examples';
import { PaymentsService } from './payments.service';

@ApiTags('Payments')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('payments')
export class PaymentActionsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payments:void')
  @ApiOperation({ summary: 'Void an incorrect payment record' })
  @ApiValidationError()
  @ApiNotFoundError('Payment not found')
  @ApiConflictError('Payment has active refunds')
  @ApiSuccessExample(PaymentMutationResponseDto, VOID_PAYMENT_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: PaymentMutationResponseDto })
  voidPayment(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: FinancialRecordIdParamsDto,
    @Body() dto: VoidFinancialRecordDto,
    @Req() request: Request,
  ) {
    return this.payments.voidPayment(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }

  @Post(':id/refunds')
  @RequirePermissions('payments:refund')
  @ApiOperation({ summary: 'Record a full or partial payment refund' })
  @ApiValidationError()
  @ApiNotFoundError('Payment not found')
  @ApiConflictError('Refund exceeds the payment refundable amount')
  @ApiSuccessExample(
    PaymentMutationResponseDto,
    REFUND_MUTATION_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: PaymentMutationResponseDto })
  recordRefund(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: FinancialRecordIdParamsDto,
    @Body() dto: RecordRefundDto,
    @Req() request: Request,
  ) {
    return this.payments.recordRefund(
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

@ApiTags('Payments')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('payment-refunds')
export class PaymentRefundActionsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payments:void')
  @ApiOperation({ summary: 'Void an incorrect refund record' })
  @ApiValidationError()
  @ApiNotFoundError('Refund not found')
  @ApiSuccessExample(PaymentMutationResponseDto, VOID_REFUND_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: PaymentMutationResponseDto })
  voidRefund(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: FinancialRecordIdParamsDto,
    @Body() dto: VoidFinancialRecordDto,
    @Req() request: Request,
  ) {
    return this.payments.voidRefund(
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
