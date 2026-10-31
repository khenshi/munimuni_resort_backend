import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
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
import { HousekeepingCatalogService } from './housekeeping-catalog.service';
import {
  AccommodationTypeMaterialStandardsParamsDto,
  AccommodationTypeMaterialStandardsResponseDto,
  AccommodationUnitMaterialAdditionsParamsDto,
  AccommodationUnitMaterialAdditionsResponseDto,
  CreateHousekeepingTaskTypeDto,
  HousekeepingTaskTypeIdParamsDto,
  HousekeepingTaskTypeListResponseDto,
  HousekeepingTaskTypeResponseDto,
  ListHousekeepingTaskTypesQueryDto,
  ReplaceAccommodationTypeMaterialStandardsDto,
  ReplaceAccommodationUnitMaterialAdditionsDto,
  ReplaceHousekeepingTaskTypeMaterialsDto,
  UpdateHousekeepingTaskTypeDto,
} from './dto/housekeeping-catalog.dto';

@ApiTags('Housekeeping Configuration')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Housekeeping configuration record not found')
@Controller('housekeeping/task-types')
export class HousekeepingTaskTypesController {
  constructor(private readonly catalog: HousekeepingCatalogService) {}

  @Get()
  @RequirePermissions('housekeeping:read')
  @ApiOperation({
    summary: 'List seeded and configured housekeeping task types',
  })
  @ZodResponse({
    status: HttpStatus.OK,
    type: HousekeepingTaskTypeListResponseDto,
  })
  list(@Query() query: ListHousekeepingTaskTypesQueryDto) {
    return this.catalog.listTaskTypes(query);
  }

  @Get(':id')
  @RequirePermissions('housekeeping:read')
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingTaskTypeResponseDto })
  get(@Param() params: HousekeepingTaskTypeIdParamsDto) {
    return this.catalog.getTaskType(params.id);
  }

  @Post()
  @RequirePermissions('housekeeping:configure')
  @ApiOperation({ summary: 'Create a configurable housekeeping task type' })
  @ApiConflictError('Task type code is already in use')
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingTaskTypeResponseDto,
  })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingTaskTypeDto,
    @Req() request: Request,
  ) {
    return this.catalog.createTaskType(actor, dto, this.context(request));
  }

  @Patch(':id')
  @RequirePermissions('housekeeping:configure')
  @ApiOperation({ summary: 'Update a housekeeping task type' })
  @ApiConflictError('The system task type cannot be deactivated')
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingTaskTypeResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: HousekeepingTaskTypeIdParamsDto,
    @Body() dto: UpdateHousekeepingTaskTypeDto,
    @Req() request: Request,
  ) {
    return this.catalog.updateTaskType(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }

  @Put(':id/materials')
  @RequirePermissions('housekeeping:configure')
  @ApiOperation({ summary: 'Replace the default materials for a task type' })
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingTaskTypeResponseDto })
  replaceMaterials(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: HousekeepingTaskTypeIdParamsDto,
    @Body() dto: ReplaceHousekeepingTaskTypeMaterialsDto,
    @Req() request: Request,
  ) {
    return this.catalog.replaceTaskTypeMaterials(
      actor,
      params.id,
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

@ApiTags('Accommodation Housekeeping Standards')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Accommodation type or material not found')
@Controller('accommodation-types')
export class AccommodationTypeMaterialStandardsController {
  constructor(private readonly catalog: HousekeepingCatalogService) {}

  @Get(':id/material-standards')
  @RequirePermissions('housekeeping:read')
  @ApiOperation({
    summary: 'View the expected material contents for a room type',
  })
  @ZodResponse({
    status: HttpStatus.OK,
    type: AccommodationTypeMaterialStandardsResponseDto,
  })
  list(@Param() params: AccommodationTypeMaterialStandardsParamsDto) {
    return this.catalog.listRoomStandards(params.id);
  }

  @Put(':id/material-standards')
  @RequirePermissions('housekeeping:configure')
  @ApiOperation({
    summary: 'Replace the expected material contents for a room type',
  })
  @ZodResponse({
    status: HttpStatus.OK,
    type: AccommodationTypeMaterialStandardsResponseDto,
  })
  replace(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: AccommodationTypeMaterialStandardsParamsDto,
    @Body() dto: ReplaceAccommodationTypeMaterialStandardsDto,
    @Req() request: Request,
  ) {
    return this.catalog.replaceRoomStandards(
      actor,
      params.id,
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

@ApiTags('Accommodation Housekeeping Additions')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Accommodation unit or material not found')
@Controller('accommodation-units')
export class AccommodationUnitMaterialAdditionsController {
  constructor(private readonly catalog: HousekeepingCatalogService) {}

  @Get(':id/material-additions')
  @RequirePermissions('housekeeping:read')
  @ApiOperation({
    summary: 'View room-specific additions to its type standard',
  })
  @ZodResponse({
    status: HttpStatus.OK,
    type: AccommodationUnitMaterialAdditionsResponseDto,
  })
  list(@Param() params: AccommodationUnitMaterialAdditionsParamsDto) {
    return this.catalog.listRoomAdditions(params.id);
  }

  @Put(':id/material-additions')
  @RequirePermissions('housekeeping:configure')
  @ApiOperation({ summary: 'Replace room-specific material additions' })
  @ZodResponse({
    status: HttpStatus.OK,
    type: AccommodationUnitMaterialAdditionsResponseDto,
  })
  replace(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: AccommodationUnitMaterialAdditionsParamsDto,
    @Body() dto: ReplaceAccommodationUnitMaterialAdditionsDto,
    @Req() request: Request,
  ) {
    return this.catalog.replaceRoomAdditions(
      actor,
      params.id,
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
