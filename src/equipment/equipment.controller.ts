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
import {
  EQUIPMENT_ASSET_EXAMPLE,
  EQUIPMENT_ASSET_LIST_EXAMPLE,
  CREATE_EQUIPMENT_TYPE_EXAMPLE,
  EQUIPMENT_TYPE_EXAMPLE,
  EQUIPMENT_TYPE_LIST_EXAMPLE,
} from '../common/http/swagger-success.examples';
import {
  CreateEquipmentAssetDto,
  CreateEquipmentTypeDto,
  CreateEquipmentTypeResponseDto,
  EquipmentAssetListResponseDto,
  EquipmentAssetResponseDto,
  EquipmentResourceIdParamsDto,
  EquipmentTypeListResponseDto,
  EquipmentTypeResponseDto,
  ListEquipmentAssetsQueryDto,
  ListEquipmentTypesQueryDto,
  UpdateEquipmentAssetDto,
  UpdateEquipmentStockDto,
  UpdateEquipmentTypeDto,
} from './dto/equipment.dto';
import { EquipmentService } from './equipment.service';

abstract class EquipmentControllerBase {
  protected context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}

@ApiTags('Rental Equipment Assets')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('equipment-assets')
export class EquipmentAssetsController extends EquipmentControllerBase {
  constructor(private readonly equipment: EquipmentService) {
    super();
  }

  @Post()
  @RequirePermissions('equipment:create')
  @ApiOperation({
    summary: 'Create an individually tracked rental equipment asset',
  })
  @ApiValidationError()
  @ApiConflictError('Equipment asset code is already in use')
  @ApiSuccessExample(
    EquipmentAssetResponseDto,
    EQUIPMENT_ASSET_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: EquipmentAssetResponseDto })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateEquipmentAssetDto,
    @Req() request: Request,
  ) {
    return this.equipment.createAsset(actor, dto, this.context(request));
  }

  @Get()
  @RequirePermissions('equipment:read')
  @ApiOperation({
    summary: 'List individually tracked rental equipment assets',
  })
  @ApiValidationError()
  @ApiSuccessExample(
    EquipmentAssetListResponseDto,
    EQUIPMENT_ASSET_LIST_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentAssetListResponseDto })
  list(@Query() query: ListEquipmentAssetsQueryDto) {
    return this.equipment.listAssets(query);
  }

  @Get(':id')
  @RequirePermissions('equipment:read')
  @ApiOperation({ summary: 'View a rental equipment asset' })
  @ApiValidationError()
  @ApiNotFoundError('Equipment asset not found')
  @ApiSuccessExample(EquipmentAssetResponseDto, EQUIPMENT_ASSET_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentAssetResponseDto })
  get(@Param() params: EquipmentResourceIdParamsDto) {
    return this.equipment.getAsset(params.id);
  }

  @Patch(':id')
  @RequirePermissions('equipment:update')
  @ApiOperation({ summary: 'Update a rental equipment asset' })
  @ApiValidationError()
  @ApiNotFoundError('Equipment asset not found')
  @ApiConflictError('Equipment asset code is already in use')
  @ApiSuccessExample(EquipmentAssetResponseDto, EQUIPMENT_ASSET_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentAssetResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentResourceIdParamsDto,
    @Body() dto: UpdateEquipmentAssetDto,
    @Req() request: Request,
  ) {
    return this.equipment.updateAsset(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }
}

@ApiTags('Rental Equipment Types')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('equipment-types')
export class EquipmentTypesController extends EquipmentControllerBase {
  constructor(private readonly equipment: EquipmentService) {
    super();
  }

  @Post()
  @RequirePermissions('equipment:create')
  @ApiOperation({
    summary: 'Create an inactive rental equipment type profile',
    description:
      'Every type requires a positive rentalPrice and pricingMode. isRentable is rejected; use status to control rental availability.',
  })
  @ApiValidationError()
  @ApiConflictError('Equipment type name is already in use')
  @ApiSuccessExample(
    CreateEquipmentTypeResponseDto,
    CREATE_EQUIPMENT_TYPE_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: CreateEquipmentTypeResponseDto,
  })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateEquipmentTypeDto,
    @Req() request: Request,
  ) {
    return this.equipment.createType(actor, dto, this.context(request));
  }

  @Get()
  @RequirePermissions('equipment:read')
  @ApiOperation({
    summary: 'List rental equipment type profiles and calculated stock',
  })
  @ApiValidationError()
  @ApiSuccessExample(EquipmentTypeListResponseDto, EQUIPMENT_TYPE_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentTypeListResponseDto })
  list(@Query() query: ListEquipmentTypesQueryDto) {
    return this.equipment.listTypes(query);
  }

  @Get(':id')
  @RequirePermissions('equipment:read')
  @ApiOperation({ summary: 'View a rental equipment type profile' })
  @ApiValidationError()
  @ApiNotFoundError('Equipment type not found')
  @ApiSuccessExample(EquipmentTypeResponseDto, EQUIPMENT_TYPE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentTypeResponseDto })
  get(@Param() params: EquipmentResourceIdParamsDto) {
    return this.equipment.getType(params.id);
  }

  @Patch(':id')
  @RequirePermissions('equipment:update')
  @ApiOperation({
    summary: 'Update a rental equipment type profile',
    description:
      'PER_INTERVAL uses rentalPrice per rentalIntervalMinutes (1–1440 whole minutes), e.g. 50.00 per 3 minutes. PER_HOUR remains per 60 minutes. Intervals apply only to PER_INTERVAL.',
  })
  @ApiValidationError()
  @ApiNotFoundError('Equipment type not found')
  @ApiConflictError('Equipment type name is already in use')
  @ApiSuccessExample(EquipmentTypeResponseDto, EQUIPMENT_TYPE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentTypeResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentResourceIdParamsDto,
    @Body() dto: UpdateEquipmentTypeDto,
    @Req() request: Request,
  ) {
    return this.equipment.updateType(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }

  @Patch(':id/stock')
  @RequirePermissions('equipment:update')
  @ApiOperation({
    summary: 'Set stock counts for quantity-tracked rental equipment',
  })
  @ApiValidationError()
  @ApiNotFoundError('Equipment type not found')
  @ApiSuccessExample(EquipmentTypeResponseDto, EQUIPMENT_TYPE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentTypeResponseDto })
  updateStock(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentResourceIdParamsDto,
    @Body() dto: UpdateEquipmentStockDto,
    @Req() request: Request,
  ) {
    return this.equipment.updateStock(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }
}
