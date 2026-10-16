import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  ParseFilePipe,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ZodResponse } from 'nestjs-zod';
import type { Request } from 'express';
import { Public } from '../auth/decorators/auth.decorators';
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
import { BookingPaymentRequestsService } from './booking-payment-requests.service';
import {
  BookingPaymentRequestResponseDto,
  LookupBookingPaymentRequestDto,
  SubmitBookingPaymentRequestDto,
} from './dto/booking-payment-requests.dto';
import { BOOKING_PAYMENT_REQUEST_EXAMPLE } from './booking-payment-requests.examples';

@ApiTags('Public Booking Payment Requests')
@Public()
@Throttle({ default: { limit: 10, ttl: 60_000 } })
@Controller('public/booking-payment-requests')
export class PublicBookingPaymentRequestsController {
  constructor(private readonly requests: BookingPaymentRequestsService) {}

  @Post()
  @UseInterceptors(
    ImageUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 16 },
    }),
  )
  @ApiOperation({
    summary: 'Submit private payment proof for an active checkout hold',
    description:
      'A timely exact payment proof becomes pending staff review and keeps the hold. Late or mismatched proof is rejected without creating a payment or reservation.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: [
        'holdReference',
        'amount',
        'externalReference',
        'idempotencyKey',
        'file',
      ],
      properties: {
        holdReference: { type: 'string', example: 'HOLD-0123456789ABCDEF' },
        amount: {
          type: 'string',
          pattern: '^(?:0|[1-9]\\d{0,9})\\.\\d{2}$',
          example: '1200.00',
        },
        externalReference: { type: 'string', minLength: 1, maxLength: 150 },
        idempotencyKey: { type: 'string', format: 'uuid' },
        file: {
          type: 'string',
          format: 'binary',
          description: 'One JPEG, PNG, or WebP, at most 5 MB.',
        },
      },
    },
  })
  @ApiValidationError()
  @ApiNotFoundError('Checkout hold not found')
  @ApiConflictError(
    'Idempotency key conflicts or package pricing is incomplete',
  )
  @ApiBadGatewayError('Private media storage upload failed')
  @ApiRateLimitError()
  @ApiSuccessExample(
    BookingPaymentRequestResponseDto,
    BOOKING_PAYMENT_REQUEST_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: BookingPaymentRequestResponseDto,
  })
  submit(
    @UploadedFile(new ParseFilePipe({ fileIsRequired: true }))
    file: Express.Multer.File,
    @Body() dto: SubmitBookingPaymentRequestDto,
    @Req() request: Request,
  ): Promise<BookingPaymentRequestResponseDto> {
    return this.requests.submit(file, dto, {
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
  }

  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Look up a payment request using its reference',
  })
  @ApiValidationError()
  @ApiNotFoundError('Payment request not found')
  @ApiBadGatewayError('Private media access failed')
  @ApiRateLimitError()
  @ApiSuccessExample(
    BookingPaymentRequestResponseDto,
    BOOKING_PAYMENT_REQUEST_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: BookingPaymentRequestResponseDto,
  })
  lookup(
    @Body() dto: LookupBookingPaymentRequestDto,
  ): Promise<BookingPaymentRequestResponseDto> {
    return this.requests.lookup(dto);
  }
}
