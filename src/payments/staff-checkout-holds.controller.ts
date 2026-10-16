import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseFilePipe,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { Request } from 'express';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import {
  ApiBadGatewayError,
  ApiConflictError,
  ApiGoneError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ImageUploadErrorInterceptor } from '../media/image-upload-error.interceptor';
import { MAX_IMAGE_SIZE_BYTES } from '../media/media.types';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { StaffCheckoutHoldsService } from './staff-checkout-holds.service';
import {
  STAFF_CHECKOUT_COMPLETION_EXAMPLE,
  STAFF_CHECKOUT_HOLD_EXAMPLE,
} from './staff-checkout-holds.examples';
import {
  StaffCheckoutHoldCompletionDto,
  StaffCheckoutHoldCompletionResponseDto,
  StaffCheckoutHoldReferenceDto,
  StaffCheckoutHoldResponseDto,
  StartCheckoutHoldDto,
} from './dto/checkout-holds.dto';

@ApiTags('Staff Checkout Holds')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('checkout-holds/staff')
export class StaffCheckoutHoldsController {
  constructor(private readonly holds: StaffCheckoutHoldsService) {}

  @Post()
  @RequirePermissions('reservations:create', 'payments:create')
  @ApiOperation({
    summary: 'Create a staff advance-booking checkout hold',
    description:
      'Revalidates the quote and accommodation inventory, then holds the selected units until the configured checkout-hold expiry. The hold starts when the Admin frontend enters its Payment step.',
  })
  @ApiValidationError()
  @ApiConflictError('Pricing, availability, or idempotency conflict')
  @ApiSuccessExample(
    StaffCheckoutHoldResponseDto,
    STAFF_CHECKOUT_HOLD_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: StaffCheckoutHoldResponseDto,
  })
  start(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: StartCheckoutHoldDto,
    @Req() request: Request,
  ): Promise<StaffCheckoutHoldResponseDto> {
    return this.holds.start(actor, dto, this.context(request));
  }

  @Get(':reference')
  @RequirePermissions('reservations:read', 'payments:read')
  @ApiOperation({ summary: 'Read a staff advance-booking checkout hold' })
  @ApiValidationError()
  @ApiNotFoundError('Staff checkout hold not found')
  @ZodResponse({ status: HttpStatus.OK, type: StaffCheckoutHoldResponseDto })
  findOne(
    @Param() params: StaffCheckoutHoldReferenceDto,
  ): Promise<StaffCheckoutHoldResponseDto> {
    return this.holds.findOne(params.reference);
  }

  @Post(':reference/complete')
  @RequirePermissions('reservations:create', 'payments:create')
  @UseInterceptors(
    ImageUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 8 },
    }),
  )
  @ApiOperation({
    summary: 'Complete a staff advance-booking checkout hold',
    description:
      'Verifies the active hold, exact amount, selected receiving account, and payment proof, then creates one confirmed reservation and one initial payment in the same transaction. This route does not create a payment-review request.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: [
        'amount',
        'paymentAccountId',
        'externalReference',
        'idempotencyKey',
        'file',
      ],
      properties: {
        amount: {
          type: 'string',
          pattern: '^(?:0|[1-9]\\d{0,9})\\.\\d{2}$',
          example: '1200.00',
        },
        paymentAccountId: { type: 'string', format: 'uuid' },
        externalReference: { type: 'string', minLength: 1, maxLength: 150 },
        idempotencyKey: { type: 'string', format: 'uuid' },
        file: {
          type: 'string',
          format: 'binary',
          description: 'One JPEG, PNG, or WebP proof image, at most 5 MB.',
        },
      },
    },
  })
  @ApiValidationError()
  @ApiNotFoundError('Staff checkout hold or payment account not found')
  @ApiGoneError('Staff checkout hold has expired')
  @ApiConflictError('Amount, inventory, account, or idempotency conflict')
  @ApiBadGatewayError('Private media storage upload failed')
  @ApiSuccessExample(
    StaffCheckoutHoldCompletionResponseDto,
    STAFF_CHECKOUT_COMPLETION_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: StaffCheckoutHoldCompletionResponseDto,
  })
  complete(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: StaffCheckoutHoldReferenceDto,
    @Body() dto: StaffCheckoutHoldCompletionDto,
    @UploadedFile(new ParseFilePipe({ fileIsRequired: true }))
    file: Express.Multer.File,
    @Req() request: Request,
  ): Promise<StaffCheckoutHoldCompletionResponseDto> {
    return this.holds.complete(
      actor,
      params.reference,
      dto,
      file,
      this.context(request),
    );
  }

  private context(request: Request) {
    return {
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    };
  }
}
