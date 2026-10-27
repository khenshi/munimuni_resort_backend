import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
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
  CreateVoucherDto,
  ListVouchersQueryDto,
  UpdateVoucherDto,
  VoucherListResponseDto,
  VoucherParamsDto,
  VoucherResponseDto,
} from './dto/vouchers.dto';
import { VouchersService } from './vouchers.service';

const definitionExample = {
  code: 'STAY10',
  name: 'Ten percent overnight discount',
  status: 'ACTIVE',
  discountType: 'PERCENTAGE',
  value: '10.00',
  applicationBasis: 'SUBTOTAL',
  chargeScope: 'PACKAGE_ONLY',
  packageType: 'OVERNIGHT',
  packageIds: [],
  startsAt: null,
  endsAt: null,
};
const responseExample = {
  ...definitionExample,
  id: '4da3afc6-497f-4a84-97ee-76f9769e1cb7',
  redemptionStatus: 'AVAILABLE',
  redeemedAt: null,
  createdAt: '2026-10-27T00:00:00.000Z',
  updatedAt: '2026-10-27T00:00:00.000Z',
};

@ApiTags('Vouchers')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('vouchers')
export class VouchersController {
  constructor(private readonly vouchers: VouchersService) {}

  @Get()
  @RequirePermissions('vouchers:read')
  @ApiOperation({ summary: 'List voucher definitions' })
  @ApiValidationError()
  @ApiSuccessExample(VoucherListResponseDto, {
    data: [responseExample],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  })
  @ZodResponse({ status: HttpStatus.OK, type: VoucherListResponseDto })
  list(@Query() query: ListVouchersQueryDto) {
    return this.vouchers.list(query);
  }

  @Get(':id')
  @RequirePermissions('vouchers:read')
  @ApiOperation({ summary: 'Read a voucher definition' })
  @ApiNotFoundError('Voucher not found')
  @ApiSuccessExample(VoucherResponseDto, responseExample)
  @ZodResponse({ status: HttpStatus.OK, type: VoucherResponseDto })
  findOne(@Param() params: VoucherParamsDto) {
    return this.vouchers.findOne(params.id);
  }

  @Post()
  @RequirePermissions('vouchers:create')
  @ApiOperation({ summary: 'Create a booking voucher' })
  @ApiValidationError()
  @ApiConflictError('Voucher code already exists')
  @ApiBody({
    type: CreateVoucherDto,
    examples: {
      overnight: {
        value: { ...definitionExample, reason: 'Launch overnight promotion' },
      },
    },
  })
  @ApiSuccessExample(VoucherResponseDto, responseExample, HttpStatus.CREATED)
  @ZodResponse({ status: HttpStatus.CREATED, type: VoucherResponseDto })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateVoucherDto,
    @Req() request: Request,
  ) {
    return this.vouchers.create(actor, dto, this.context(request));
  }

  @Patch(':id')
  @RequirePermissions('vouchers:update')
  @ApiOperation({
    summary: 'Update, activate, or deactivate a voucher with a reason',
    description:
      'Voucher codes are immutable. Saved booking prices retain their voucher evidence after catalog changes.',
  })
  @ApiValidationError()
  @ApiNotFoundError('Voucher not found')
  @ApiSuccessExample(VoucherResponseDto, responseExample)
  @ZodResponse({ status: HttpStatus.OK, type: VoucherResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: VoucherParamsDto,
    @Body() dto: UpdateVoucherDto,
    @Req() request: Request,
  ) {
    return this.vouchers.update(actor, params.id, dto, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
