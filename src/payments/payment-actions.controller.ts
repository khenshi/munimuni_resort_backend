import { FileInterceptor } from '@nestjs/platform-express';
import { ImageUploadErrorInterceptor } from '../media/image-upload-error.interceptor';
import { MAX_IMAGE_SIZE_BYTES } from '../media/media.types';
import {
  PaymentEvidenceResponseDto,
  RefundEvidenceResponseDto,
} from './dto/payments.dto';
import {
  Body,
  Get,
  UploadedFile,
  UseInterceptors,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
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

  @Get(':id/evidence')
  @RequirePermissions('payments:read')
  @ApiOperation({
    summary: 'Retrieve a short-lived private payment evidence link',
  })
  @ApiNotFoundError('Payment evidence not found')
  @ZodResponse({ status: HttpStatus.OK, type: PaymentEvidenceResponseDto })
  evidence(@Param() params: FinancialRecordIdParamsDto) {
    return this.payments.paymentEvidence(params.id);
  }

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
  @UseInterceptors(
    ImageUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 10 },
    }),
  )
  @RequirePermissions('payments:refund')
  @ApiOperation({ summary: 'Record a full or partial payment refund' })
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['amount', 'method', 'reason', 'refundedAt'],
      properties: {
        amount: { type: 'string', example: '500.00' },
        method: {
          type: 'string',
          enum: ['CASH', 'BANK_TRANSFER', 'E_WALLET', 'CARD', 'OTHER'],
        },
        paymentAccountId: {
          type: 'string',
          format: 'uuid',
          description:
            'Required for BANK_TRANSFER and E_WALLET; omit for CASH, CARD, and OTHER',
        },
        externalReference: {
          type: 'string',
          description: 'Required for every non-cash refund',
        },
        reason: { type: 'string' },
        refundedAt: { type: 'string', format: 'date-time' },
        settlementId: {
          type: 'string',
          format: 'uuid',
          description:
            'Required when the booking has an outstanding refund obligation',
        },
        idempotencyKey: {
          type: 'string',
          format: 'uuid',
          description: 'Required with evidence uploads',
        },
        file: {
          type: 'string',
          format: 'binary',
          description: 'Optional JPEG, PNG or WebP, at most 5 MB',
        },
      },
    },
  })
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
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() request: Request,
  ) {
    return this.payments.recordRefund(
      actor,
      params.id,
      dto,
      this.context(request),
      file,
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
  @Get(':id/evidence')
  @RequirePermissions('payments:read')
  @ApiOperation({
    summary: 'Retrieve a short-lived private refund evidence link',
  })
  @ApiNotFoundError('Refund evidence not found')
  @ZodResponse({ status: HttpStatus.OK, type: RefundEvidenceResponseDto })
  evidence(@Param() p: FinancialRecordIdParamsDto) {
    return this.payments.refundEvidence(p.id);
  }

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
