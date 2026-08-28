import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../auth/decorators/auth.decorators';
import type { SessionContext } from '../auth/auth.types';
import {
  ApiBadGatewayError,
  ApiConflictError,
  ApiNotFoundError,
  ApiRateLimitError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { ImageUploadErrorInterceptor } from '../media/image-upload-error.interceptor';
import { MAX_IMAGE_SIZE_BYTES } from '../media/media.types';
import {
  LookupPaymentSubmissionsDto,
  PaymentSubmissionListResponseDto,
  PaymentSubmissionResponseDto,
  SubmitPaymentProofDto,
} from './dto/payment-submissions.dto';
import {
  PAYMENT_SUBMISSION_EXAMPLE,
  PAYMENT_SUBMISSION_LIST_EXAMPLE,
} from './payment-submissions.examples';
import { PaymentSubmissionsService } from './payment-submissions.service';

@ApiTags('Public Payment Submissions')
@Public()
@Throttle({ default: { limit: 10, ttl: 60_000 } })
@Controller('public/reservations/payment-submissions')
export class PublicPaymentSubmissionsController {
  constructor(private readonly submissions: PaymentSubmissionsService) {}

  @Post()
  @UseInterceptors(
    ImageUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 6 },
    }),
  )
  @ApiOperation({ summary: 'Submit one private payment proof for review' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'bookingReference', 'email', 'amount', 'method'],
      properties: {
        file: { type: 'string', format: 'binary' },
        bookingReference: { type: 'string' },
        email: { type: 'string', format: 'email' },
        amount: { type: 'string', example: '600.00' },
        method: {
          type: 'string',
          enum: ['CASH', 'BANK_TRANSFER', 'E_WALLET', 'CARD', 'OTHER'],
        },
        externalReference: { type: 'string', nullable: true, maxLength: 150 },
        idempotencyKey: { type: 'string', format: 'uuid' },
      },
    },
  })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiConflictError('Submission exceeds the balance or idempotency conflicts')
  @ApiRateLimitError()
  @ApiBadGatewayError('Private media storage upload failed')
  @ApiSuccessExample(
    PaymentSubmissionResponseDto,
    PAYMENT_SUBMISSION_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: PaymentSubmissionResponseDto,
  })
  submit(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: SubmitPaymentProofDto,
    @Req() request: Request,
  ): Promise<PaymentSubmissionResponseDto> {
    return this.submissions.submit(file, dto, this.context(request));
  }

  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Look up customer payment-proof submissions' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiRateLimitError()
  @ApiSuccessExample(
    PaymentSubmissionListResponseDto,
    PAYMENT_SUBMISSION_LIST_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: PaymentSubmissionListResponseDto,
  })
  lookup(
    @Body() dto: LookupPaymentSubmissionsDto,
  ): Promise<PaymentSubmissionListResponseDto> {
    return this.submissions.lookup(dto);
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
