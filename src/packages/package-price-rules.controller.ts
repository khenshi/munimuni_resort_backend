import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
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
import { PackageIdParamsDto } from './dto/packages.dto';
import {
  CreatePriceRuleDto,
  PriceRuleListResponseDto,
  PriceRuleParamsDto,
  PriceRuleResponseDto,
  UpdatePriceRuleDto,
} from './dto/package-price-rules.dto';
import { PackagePriceRulesService } from './package-price-rules.service';

const RULE_EXAMPLE = {
  id: 'ed4c4d0b-4d5d-4d53-bdb4-1deddb983fee',
  packageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
  name: 'Sunday rate',
  unit: 'PER_GUEST',
  amount: '300.00',
  kind: 'WEEKDAY',
  startDate: null,
  endDate: null,
  dayOfWeek: 'SUNDAY',
  status: 'ACTIVE',
  createdAt: '2026-10-27T00:00:00.000Z',
  updatedAt: '2026-10-27T00:00:00.000Z',
};

@ApiTags('Packages')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('packages/:id/price-rules')
export class PackagePriceRulesController {
  constructor(private readonly rules: PackagePriceRulesService) {}
  @Get()
  @RequirePermissions('packages:read')
  @ApiOperation({ summary: 'List package price rules' })
  @ApiNotFoundError('Package not found')
  @ApiSuccessExample(PriceRuleListResponseDto, { data: [RULE_EXAMPLE] })
  @ZodResponse({ status: HttpStatus.OK, type: PriceRuleListResponseDto })
  list(@Param() params: PackageIdParamsDto) {
    return this.rules.list(params.id);
  }
  @Post()
  @RequirePermissions('packages:update')
  @ApiOperation({ summary: 'Create a package price rule' })
  @ApiValidationError()
  @ApiNotFoundError('Package not found')
  @ApiConflictError('Active price rules overlap')
  @ApiSuccessExample(PriceRuleResponseDto, RULE_EXAMPLE, HttpStatus.CREATED)
  @ZodResponse({ status: HttpStatus.CREATED, type: PriceRuleResponseDto })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PackageIdParamsDto,
    @Body() dto: CreatePriceRuleDto,
    @Req() request: Request,
  ) {
    return this.rules.create(actor, params.id, dto, this.context(request));
  }
  @Patch(':ruleId')
  @RequirePermissions('packages:update')
  @ApiOperation({ summary: 'Update or deactivate a package price rule' })
  @ApiValidationError()
  @ApiNotFoundError('Package or price rule not found')
  @ApiConflictError('Active price rules overlap')
  @ApiSuccessExample(PriceRuleResponseDto, RULE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: PriceRuleResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PriceRuleParamsDto,
    @Body() dto: UpdatePriceRuleDto,
    @Req() request: Request,
  ) {
    return this.rules.update(
      actor,
      params.id,
      params.ruleId,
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
