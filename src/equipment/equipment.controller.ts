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
  EQUIPMENT_CATEGORY_EXAMPLE,
  EQUIPMENT_CATEGORY_LIST_EXAMPLE,
  EQUIPMENT_TYPE_EXAMPLE,
  EQUIPMENT_TYPE_LIST_EXAMPLE,
} from '../common/http/swagger-success.examples';
import {
  CreateEquipmentCategoryDto,
  CreateEquipmentTypeDto,
  EquipmentCategoryListResponseDto,
  EquipmentCategoryResponseDto,
  EquipmentResourceIdParamsDto,
  EquipmentTypeListResponseDto,
  EquipmentTypeResponseDto,
  ListEquipmentCategoriesQueryDto,
  ListEquipmentTypesQueryDto,
  UpdateEquipmentCategoryDto,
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
  @ApiOperation({ summary: 'Update an equipment type profile' })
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
}
