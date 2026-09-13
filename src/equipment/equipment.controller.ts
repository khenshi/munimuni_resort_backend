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
  EQUIPMENT_CATEGORY_EXAMPLE,
  EQUIPMENT_CATEGORY_LIST_EXAMPLE,
  EQUIPMENT_TYPE_EXAMPLE,
  EQUIPMENT_TYPE_LIST_EXAMPLE,
} from '../common/http/swagger-success.examples';
import {
  CreateEquipmentAssetDto,
  CreateEquipmentCategoryDto,
  CreateEquipmentTypeDto,
  EquipmentAssetListResponseDto,
  EquipmentAssetResponseDto,
  EquipmentCategoryListResponseDto,
  EquipmentCategoryResponseDto,
  EquipmentResourceIdParamsDto,
  EquipmentTypeListResponseDto,
  EquipmentTypeResponseDto,
  ListEquipmentAssetsQueryDto,
  ListEquipmentCategoriesQueryDto,
  ListEquipmentTypesQueryDto,
  UpdateEquipmentCategoryDto,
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

@ApiTags('Equipment Categories')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('equipment-categories')
export class EquipmentCategoriesController extends EquipmentControllerBase {
  constructor(private readonly equipment: EquipmentService) {
    super();
  }

  @Post()
  @RequirePermissions('equipment:create')
  @ApiOperation({ summary: 'Create an equipment category' })
  @ApiValidationError()
  @ApiConflictError('Equipment category name is already in use')
  @ApiSuccessExample(
    EquipmentCategoryResponseDto,
    EQUIPMENT_CATEGORY_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: EquipmentCategoryResponseDto,
  })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateEquipmentCategoryDto,
    @Req() request: Request,
  ) {
    return this.equipment.createCategory(actor, dto, this.context(request));
  }

  @Get()
  @RequirePermissions('equipment:read')
  @ApiOperation({ summary: 'List equipment categories' })
  @ApiValidationError()
  @ApiSuccessExample(
    EquipmentCategoryListResponseDto,
    EQUIPMENT_CATEGORY_LIST_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: EquipmentCategoryListResponseDto,
  })
  list(@Query() query: ListEquipmentCategoriesQueryDto) {
    return this.equipment.listCategories(query);
  }

  @Get(':id')
  @RequirePermissions('equipment:read')
  @ApiOperation({ summary: 'View an equipment category' })
  @ApiValidationError()
  @ApiNotFoundError('Equipment category not found')
  @ApiSuccessExample(EquipmentCategoryResponseDto, EQUIPMENT_CATEGORY_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentCategoryResponseDto })
  get(@Param() params: EquipmentResourceIdParamsDto) {
    return this.equipment.getCategory(params.id);
  }

  @Patch(':id')
  @RequirePermissions('equipment:update')
  @ApiOperation({ summary: 'Update an equipment category' })
  @ApiValidationError()
  @ApiNotFoundError('Equipment category not found')
  @ApiConflictError('Equipment category name is already in use')
  @ApiSuccessExample(EquipmentCategoryResponseDto, EQUIPMENT_CATEGORY_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentCategoryResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentResourceIdParamsDto,
    @Body() dto: UpdateEquipmentCategoryDto,
    @Req() request: Request,
  ) {
    return this.equipment.updateCategory(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }
}

@ApiTags('Equipment Assets')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('equipment-assets')
export class EquipmentAssetsController extends EquipmentControllerBase {
  constructor(private readonly equipment: EquipmentService) {
    super();
  }

  @Post()
  @RequirePermissions('equipment:create')
  @ApiOperation({ summary: 'Create an individually tracked equipment asset' })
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
  @ApiOperation({ summary: 'List individually tracked equipment assets' })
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
  @ApiOperation({ summary: 'View an equipment asset' })
  @ApiValidationError()
  @ApiNotFoundError('Equipment asset not found')
  @ApiSuccessExample(EquipmentAssetResponseDto, EQUIPMENT_ASSET_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentAssetResponseDto })
  get(@Param() params: EquipmentResourceIdParamsDto) {
    return this.equipment.getAsset(params.id);
  }

  @Patch(':id')
  @RequirePermissions('equipment:update')
  @ApiOperation({ summary: 'Update an equipment asset' })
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

@ApiTags('Equipment Types')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('equipment-types')
export class EquipmentTypesController extends EquipmentControllerBase {
  constructor(private readonly equipment: EquipmentService) {
    super();
  }

  @Post()
  @RequirePermissions('equipment:create')
  @ApiOperation({ summary: 'Create an inactive equipment type profile' })
  @ApiValidationError()
  @ApiConflictError('Equipment type name is already in use')
  @ApiSuccessExample(
    EquipmentTypeResponseDto,
    EQUIPMENT_TYPE_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: EquipmentTypeResponseDto })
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
    summary: 'List equipment type profiles and calculated stock',
  })
  @ApiValidationError()
  @ApiSuccessExample(EquipmentTypeListResponseDto, EQUIPMENT_TYPE_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentTypeListResponseDto })
  list(@Query() query: ListEquipmentTypesQueryDto) {
    return this.equipment.listTypes(query);
  }

  @Get(':id')
  @RequirePermissions('equipment:read')
  @ApiOperation({ summary: 'View an equipment type profile' })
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
    summary: 'Update an equipment type profile',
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
  @ApiOperation({ summary: 'Set stock counts for quantity-tracked equipment' })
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
