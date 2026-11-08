import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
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
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { ImageUploadErrorInterceptor } from '../media/image-upload-error.interceptor';
import { MAX_IMAGE_SIZE_BYTES } from '../media/media.types';
import {
  ReservationIdParamsDto,
  StaffReservationResponseDto,
} from './dto/reservations.dto';
import { CreateWalkInDto, WalkInEvidenceResponseDto } from './dto/walk-ins.dto';
import { WALK_IN_RESERVATION_EXAMPLE } from './reservations.examples';
import { WalkInsService } from './walk-ins.service';

@ApiTags('Walk-in Bookings')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('reservations/walk-ins')
export class WalkInsController {
  constructor(private readonly walkIns: WalkInsService) {}

  @Post()
  @RequirePermissions('reservations:create', 'payments:create')
  @UseInterceptors(
    ImageUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 15 },
    }),
  )
  @ApiOperation({
    summary: 'Create a fully paid confirmed walk-in booking',
    description:
      'Starts today in Asia/Manila. Staff verifies payment on the spot. Online reference is required; screenshot is optional. This action does not check guests in.',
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
        'phone',
        'quotedTotalAmount',
        'amount',
        'method',
        'idempotencyKey',
      ],
      properties: {
        packageId: { type: 'string', format: 'uuid' },
        startDate: {
          type: 'string',
          format: 'date',
          description: 'Today in Asia/Manila',
        },
        endDate: {
          type: 'string',
          format: 'date',
          description: 'Required for overnight; omit for day tours',
        },
        guestCount: { type: 'integer', minimum: 1, maximum: 1000 },
        firstName: { type: 'string', minLength: 1, maxLength: 100 },
        lastName: { type: 'string', minLength: 1, maxLength: 100 },
        email: {
          type: 'string',
          format: 'email',
          maxLength: 320,
          description: 'Optional; omit when unavailable',
        },
        phone: { type: 'string', example: '+639171234567' },
        specialRequests: { type: 'string', maxLength: 2000 },
        selectedExtras: {
          type: 'string',
          description: 'JSON array of {extraId, quantity?}; defaults to []',
          example: '[]',
        },
        quotedTotalAmount: {
          type: 'string',
          example: '1200.00',
          pattern: '^(?:0|[1-9]\\d{0,9})\\.\\d{2}$',
        },
        amount: {
          type: 'string',
          example: '1200.00',
          pattern: '^(?:0|[1-9]\\d{0,9})\\.\\d{2}$',
        },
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
          minLength: 1,
          maxLength: 150,
          description: 'Required for all non-cash methods',
        },
        idempotencyKey: { type: 'string', format: 'uuid' },
        file: {
          type: 'string',
          format: 'binary',
          description:
            'Optional online-payment screenshot: JPEG, PNG, or WebP, at most 5 MB',
        },
      },
    },
  })
  @ApiValidationError()
  @ApiNotFoundError('Package not found')
  @ApiConflictError('Price, amount, inventory, or idempotency conflict')
  @ApiBadGatewayError('Private media storage upload failed')
  @ApiSuccessExample(
    StaffReservationResponseDto,
    WALK_IN_RESERVATION_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: StaffReservationResponseDto,
  })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateWalkInDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() request: Request,
  ) {
    return this.walkIns.create(actor, dto, file, {
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
  }

  @Get(':id/payment-evidence')
  @RequirePermissions('reservations:read', 'payments:read')
  @ApiOperation({
    summary: 'Access optional walk-in payment evidence',
    description:
      'Returns a private URL valid for five minutes, or evidence=null when no screenshot was submitted.',
  })
  @ApiValidationError()
  @ApiNotFoundError('Walk-in booking not found')
  @ApiBadGatewayError('Private media access failed')
  @ApiSuccessExample(WalkInEvidenceResponseDto, { evidence: null })
  @ZodResponse({ status: HttpStatus.OK, type: WalkInEvidenceResponseDto })
  evidence(@Param() params: ReservationIdParamsDto) {
    return this.walkIns.evidence(params.id);
  }
}
