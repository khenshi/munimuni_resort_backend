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
    summary:
      'Submit checkout details and private full/downpayment proof together',
    description:
      'Acceptance holds inventory during review; it does not create a reservation. Price, amount, or inventory conflicts retain proof with REQUIRES_RECONCILIATION and inventoryHeld=false. Do not treat that response as a booked slot.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: [
        'packageId',
        'startDate',
        'guestCount',
        'firstName',
        'lastName',
        'email',
        'phone',
        'quotedTotalAmount',
        'amount',
        'method',
        'idempotencyKey',
        'file',
      ],
      properties: {
        packageId: { type: 'string', format: 'uuid' },
        startDate: { type: 'string', format: 'date' },
        endDate: {
          type: 'string',
          format: 'date',
          description: 'Required for overnight; omit for day tours.',
        },
        guestCount: { type: 'integer', minimum: 1, maximum: 1000 },
        firstName: { type: 'string', minLength: 1, maxLength: 100 },
        lastName: { type: 'string', minLength: 1, maxLength: 100 },
        email: { type: 'string', format: 'email', maxLength: 320 },
        phone: { type: 'string', example: '+639171234567' },
        specialRequests: { type: 'string', maxLength: 2000 },
        selectedExtras: {
          type: 'string',
          description:
            'JSON array of up to 20 unique { extraId, quantity? } selections. Send quantity only for PER_QUANTITY extras. Omission defaults to an empty array.',
          example: '[]',
        },
        paymentOption: {
          type: 'string',
          enum: ['FULL', 'DOWNPAYMENT'],
          description: 'Initial payment option. Omission defaults to FULL.',
          example: 'FULL',
        },
        quotedTotalAmount: {
          type: 'string',
          pattern: '^(?:0|[1-9]\\d{0,9})\\.\\d{2}$',
          example: '1200.00',
        },
        amount: {
          type: 'string',
          pattern: '^(?:0|[1-9]\\d{0,9})\\.\\d{2}$',
          example: '1200.00',
        },
        method: {
          type: 'string',
          enum: ['CASH', 'BANK_TRANSFER', 'E_WALLET', 'CARD', 'OTHER'],
        },
        externalReference: { type: 'string', maxLength: 150 },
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
  @ApiNotFoundError('Package not found')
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
    summary: 'Look up a payment request using its reference and contact email',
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
