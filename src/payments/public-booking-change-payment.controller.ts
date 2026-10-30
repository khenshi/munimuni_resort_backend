import {
  Body,
  Controller,
  Headers,
  HttpStatus,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../auth/decorators/auth.decorators';
import type { SessionContext } from '../auth/auth.types';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiRateLimitError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ImageUploadErrorInterceptor } from '../media/image-upload-error.interceptor';
import { MAX_IMAGE_SIZE_BYTES } from '../media/media.types';
import {
  BookingChangePaymentParamsDto,
  PaymentSubmissionResponseDto,
  SubmitBookingChangePaymentProofDto,
} from './dto/payment-submissions.dto';
import { PaymentSubmissionsService } from './payment-submissions.service';

@ApiTags('Guest Booking Change Payments')
@Public()
@Throttle({ default: { limit: 10, ttl: 60_000 } })
@Controller('public/booking-management/requests')
export class PublicBookingChangePaymentController {
  constructor(private readonly submissions: PaymentSubmissionsService) {}

  @Post(':changeId/payment-submissions')
  @UseInterceptors(
    ImageUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 4 },
    }),
  )
  @ApiHeader({
    name: 'Authorization',
    description: 'Bearer booking management token',
    required: true,
  })
  @ApiOperation({
    summary: 'Submit payment proof for an approved booking change',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'amount', 'externalReference'],
      properties: {
        file: { type: 'string', format: 'binary' },
        amount: { type: 'string', example: '300.00' },
        externalReference: { type: 'string', minLength: 1, maxLength: 150 },
        idempotencyKey: { type: 'string', format: 'uuid' },
      },
    },
  })
  @ApiValidationError()
  @ApiNotFoundError('Booking change not found')
  @ApiConflictError(
    'Booking change payment is expired, invalid or already resolved',
  )
  @ApiRateLimitError()
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: PaymentSubmissionResponseDto,
  })
  submit(
    @Headers('authorization') authorization: string | undefined,
    @Param() params: BookingChangePaymentParamsDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: SubmitBookingChangePaymentProofDto,
    @Req() request: Request,
  ) {
    if (!authorization?.startsWith('Bearer '))
      throw new UnauthorizedException('Booking management token required');
    return this.submissions.submitForBookingChange(
      file,
      params.changeId,
      authorization.slice(7),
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
