import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpStatus,
  Param,
  Patch,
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
import { Throttle } from '@nestjs/throttler';
import { ZodResponse } from 'nestjs-zod';
import type { Request } from 'express';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  CurrentUser,
  Public,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import {
  ApiBadGatewayError,
  ApiConflictError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiRateLimitError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ImageUploadErrorInterceptor } from '../media/image-upload-error.interceptor';
import { MAX_IMAGE_SIZE_BYTES } from '../media/media.types';
import {
  CreatePaymentAccountDto,
  UpdatePaymentAccountDto,
  PaymentAccountParamsDto,
  PaymentAccountResponseDto,
  PaymentAccountListResponseDto,
  PublicPaymentAccountListResponseDto,
} from './dto/payment-accounts.dto';
import { PaymentAccountsService } from './payment-accounts.service';

@ApiTags('Payment Accounts')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('settings/payment-accounts')
export class PaymentAccountsController {
  constructor(private readonly accounts: PaymentAccountsService) {}

  @Get()
  @RequirePermissions('settings:read')
  @ApiOperation({
    summary: 'List all receiving accounts, including inactive accounts',
  })
  @ZodResponse({ status: HttpStatus.OK, type: PaymentAccountListResponseDto })
  list() {
    return this.accounts.list();
  }

  @Post()
  @RequirePermissions('settings:update')
  @ApiOperation({ summary: 'Create a receiving bank or wallet account' })
  @ApiValidationError()
  @ZodResponse({ status: HttpStatus.CREATED, type: PaymentAccountResponseDto })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreatePaymentAccountDto,
    @Req() request: Request,
  ) {
    return this.accounts.create(actor, dto, this.context(request));
  }

  @Patch(':id')
  @RequirePermissions('settings:update')
  @ApiOperation({ summary: 'Edit receiving account details or active status' })
  @ApiValidationError()
  @ApiNotFoundError('Payment account not found')
  @ZodResponse({ status: HttpStatus.OK, type: PaymentAccountResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PaymentAccountParamsDto,
    @Body() dto: UpdatePaymentAccountDto,
    @Req() request: Request,
  ) {
    return this.accounts.update(actor, params.id, dto, this.context(request));
  }

  @Post(':id/qr')
  @RequirePermissions('settings:update')
  @UseInterceptors(
    ImageUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 0 },
    }),
  )
  @ApiOperation({ summary: 'Upload or replace a public payment QR image' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description:
            'JPEG, PNG or WebP up to 5 MB; delivered without resizing.',
        },
      },
    },
  })
  @ApiValidationError()
  @ApiNotFoundError('Payment account not found')
  @ApiBadGatewayError('Payment account QR upload failed')
  @ApiConflictError('Account changed during upload')
  @ZodResponse({ status: HttpStatus.CREATED, type: PaymentAccountResponseDto })
  uploadQr(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PaymentAccountParamsDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() request: Request,
  ) {
    return this.accounts.uploadQr(
      actor,
      params.id,
      file,
      this.context(request),
    );
  }

  @Delete(':id/qr')
  @RequirePermissions('settings:update')
  @ApiOperation({ summary: 'Remove a receiving account QR image' })
  @ApiValidationError()
  @ApiNotFoundError('Payment account not found')
  @ZodResponse({ status: HttpStatus.OK, type: PaymentAccountResponseDto })
  removeQr(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PaymentAccountParamsDto,
    @Req() request: Request,
  ) {
    return this.accounts.removeQr(actor, params.id, this.context(request));
  }

  private context(request: Request): SessionContext {
    return { ipAddress: request.ip, userAgent: request.headers['user-agent'] };
  }
}

@ApiTags('Public Payment Accounts')
@Public()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@Controller('public/payment-accounts')
export class PublicPaymentAccountsController {
  constructor(private readonly accounts: PaymentAccountsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'View active receiving banks/wallets and public payment instructions',
  })
  @ApiRateLimitError()
  @ZodResponse({
    status: HttpStatus.OK,
    type: PublicPaymentAccountListResponseDto,
  })
  list() {
    return this.accounts.list(true);
  }
}
