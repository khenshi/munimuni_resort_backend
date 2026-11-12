import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import {
  CurrentUser,
  Public,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  ACCOMMODATION_TYPE_EXAMPLE,
  ACCOMMODATION_TYPE_LIST_EXAMPLE,
  ACCOMMODATION_UNIT_EXAMPLE,
  ACCOMMODATION_UNIT_LIST_EXAMPLE,
  AMENITY_EXAMPLE,
  AMENITY_LIST_EXAMPLE,
  CREATE_ACCOMMODATION_TYPE_EXAMPLE,
  PUBLIC_ACCOMMODATION_TYPE_LIST_EXAMPLE,
  UPDATE_ACCOMMODATION_TYPE_EXAMPLE,
} from '../common/http/swagger-success.examples';
import { AccommodationsService } from './accommodations.service';
import {
  AccommodationTypeListResponseDto,
  AccommodationTypeResponseDto,
  AccommodationUnitBookingsResponseDto,
  AccommodationUnitListResponseDto,
  AccommodationUnitResponseDto,
  AmenityListResponseDto,
  AmenityResponseDto,
  CreateAccommodationTypeDto,
  CreateAccommodationTypeResponseDto,
  CreateAccommodationUnitDto,
  CreateAmenityDto,
  ListAccommodationTypesQueryDto,
  ListAccommodationUnitsQueryDto,
  ListAmenitiesQueryDto,
  PublicAccommodationTypeListResponseDto,
  ResourceIdParamsDto,
  UpdateAccommodationTypeDto,
  UpdateAccommodationTypeResponseDto,
  UpdateAccommodationUnitDto,
  UpdateAmenityDto,
} from './dto/accommodations.dto';

@ApiTags('Accommodation Types')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('accommodation-types')
export class AccommodationTypesController {
  constructor(private readonly accommodations: AccommodationsService) {}

  @Post()
  @RequirePermissions('accommodations:create')
  @ApiOperation({ summary: 'Create an accommodation type with optional units' })
  @ApiValidationError()
  @ApiConflictError(
    'Accommodation type name or generated unit code is already in use',
  )
  @ApiSuccessExample(
    CreateAccommodationTypeResponseDto,
    CREATE_ACCOMMODATION_TYPE_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: CreateAccommodationTypeResponseDto,
  })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateAccommodationTypeDto,
    @Req() request: Request,
  ): Promise<CreateAccommodationTypeResponseDto> {
    return this.accommodations.createType(actor, dto, this.context(request));
  }

  @Get()
  @RequirePermissions('accommodations:read')
  @ApiOperation({ summary: 'List accommodation types for staff' })
  @ApiValidationError()
  @ApiSuccessExample(
    AccommodationTypeListResponseDto,
    ACCOMMODATION_TYPE_LIST_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: AccommodationTypeListResponseDto,
  })
  list(
    @Query() query: ListAccommodationTypesQueryDto,
  ): Promise<AccommodationTypeListResponseDto> {
    return this.accommodations.listTypes(query);
  }

  @Get(':id')
  @RequirePermissions('accommodations:read')
  @ApiOperation({ summary: 'View an accommodation type' })
  @ApiValidationError()
  @ApiNotFoundError('Accommodation type not found')
  @ApiSuccessExample(AccommodationTypeResponseDto, ACCOMMODATION_TYPE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: AccommodationTypeResponseDto })
  get(
    @Param() params: ResourceIdParamsDto,
  ): Promise<AccommodationTypeResponseDto> {
    return this.accommodations.getType(params.id);
  }

  @Patch(':id')
  @RequirePermissions('accommodations:update')
  @ApiOperation({
    summary: 'Update an accommodation type and optionally add physical units',
  })
  @ApiValidationError()
  @ApiNotFoundError('Accommodation type not found')
  @ApiConflictError(
    'Accommodation type name or generated unit code is already in use, or the physical-unit target is below the current total',
  )
  @ApiSuccessExample(
    UpdateAccommodationTypeResponseDto,
    UPDATE_ACCOMMODATION_TYPE_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: UpdateAccommodationTypeResponseDto,
  })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ResourceIdParamsDto,
    @Body() dto: UpdateAccommodationTypeDto,
    @Req() request: Request,
  ): Promise<UpdateAccommodationTypeResponseDto> {
    return this.accommodations.updateType(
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

@ApiTags('Accommodation Units')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('accommodation-units')
export class AccommodationUnitsController {
  constructor(private readonly accommodations: AccommodationsService) {}

  @Post()
  @RequirePermissions('accommodations:create')
  @ApiOperation({ summary: 'Create a physical accommodation unit' })
  @ApiValidationError()
  @ApiConflictError('Accommodation unit code is already in use')
  @ApiSuccessExample(
    AccommodationUnitResponseDto,
    ACCOMMODATION_UNIT_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: AccommodationUnitResponseDto,
  })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateAccommodationUnitDto,
    @Req() request: Request,
  ): Promise<AccommodationUnitResponseDto> {
    return this.accommodations.createUnit(actor, dto, this.context(request));
  }

  @Delete(':id')
  @RequirePermissions('accommodations:update')
  @ApiOperation({
    summary: 'Permanently delete an inactive accommodation unit',
  })
  @ApiNotFoundError('Accommodation unit not found')
  @ApiConflictError('Accommodation unit has reservation history')
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'Unit deleted' })
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ResourceIdParamsDto,
    @Req() request: Request,
  ): Promise<void> {
    await this.accommodations.deleteUnit(
      actor,
      params.id,
      this.context(request),
    );
  }

  @Get()
  @RequirePermissions('accommodations:read')
  @ApiOperation({ summary: 'List physical accommodation units' })
  @ApiValidationError()
  @ApiSuccessExample(
    AccommodationUnitListResponseDto,
    ACCOMMODATION_UNIT_LIST_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: AccommodationUnitListResponseDto,
  })
  list(
    @Query() query: ListAccommodationUnitsQueryDto,
  ): Promise<AccommodationUnitListResponseDto> {
    return this.accommodations.listUnits(query);
  }

  @Get(':id/bookings')
  @RequirePermissions('accommodations:read')
  @ApiOperation({
    summary: 'List upcoming and checked-in bookings for a physical unit',
  })
  @ApiValidationError()
  @ApiNotFoundError('Accommodation unit not found')
  @ZodResponse({
    status: HttpStatus.OK,
    type: AccommodationUnitBookingsResponseDto,
  })
  listBookings(
    @Param() params: ResourceIdParamsDto,
  ): Promise<AccommodationUnitBookingsResponseDto> {
    return this.accommodations.listUnitBookings(params.id);
  }

  @Get(':id')
  @RequirePermissions('accommodations:read')
  @ApiOperation({ summary: 'View a physical accommodation unit' })
  @ApiValidationError()
  @ApiNotFoundError('Accommodation unit not found')
  @ApiSuccessExample(AccommodationUnitResponseDto, ACCOMMODATION_UNIT_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: AccommodationUnitResponseDto })
  get(
    @Param() params: ResourceIdParamsDto,
  ): Promise<AccommodationUnitResponseDto> {
    return this.accommodations.getUnit(params.id);
  }

  @Patch(':id')
  @RequirePermissions('accommodations:update')
  @ApiOperation({ summary: 'Update a physical accommodation unit' })
  @ApiValidationError()
  @ApiNotFoundError('Accommodation unit not found')
  @ApiConflictError('Accommodation unit code is already in use')
  @ApiSuccessExample(AccommodationUnitResponseDto, ACCOMMODATION_UNIT_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: AccommodationUnitResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ResourceIdParamsDto,
    @Body() dto: UpdateAccommodationUnitDto,
    @Req() request: Request,
  ): Promise<AccommodationUnitResponseDto> {
    return this.accommodations.updateUnit(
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

@ApiTags('Amenities')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('amenities')
export class AmenitiesController {
  constructor(private readonly accommodations: AccommodationsService) {}

  @Post()
  @RequirePermissions('accommodations:create')
  @ApiOperation({ summary: 'Create an accommodation amenity' })
  @ApiValidationError()
  @ApiConflictError('Amenity name is already in use')
  @ApiSuccessExample(AmenityResponseDto, AMENITY_EXAMPLE, HttpStatus.CREATED)
  @ZodResponse({ status: HttpStatus.CREATED, type: AmenityResponseDto })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateAmenityDto,
    @Req() request: Request,
  ): Promise<AmenityResponseDto> {
    return this.accommodations.createAmenity(actor, dto, this.context(request));
  }

  @Get()
  @RequirePermissions('accommodations:read')
  @ApiOperation({ summary: 'List accommodation amenities' })
  @ApiValidationError()
  @ApiSuccessExample(AmenityListResponseDto, AMENITY_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: AmenityListResponseDto })
  list(@Query() query: ListAmenitiesQueryDto): Promise<AmenityListResponseDto> {
    return this.accommodations.listAmenities(query);
  }

  @Patch(':id')
  @RequirePermissions('accommodations:update')
  @ApiOperation({ summary: 'Update an accommodation amenity' })
  @ApiValidationError()
  @ApiNotFoundError('Amenity not found')
  @ApiConflictError('Amenity name is already in use')
  @ApiSuccessExample(AmenityResponseDto, AMENITY_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: AmenityResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ResourceIdParamsDto,
    @Body() dto: UpdateAmenityDto,
    @Req() request: Request,
  ): Promise<AmenityResponseDto> {
    return this.accommodations.updateAmenity(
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

@ApiTags('Public Accommodations')
@Controller('public/accommodation-types')
export class PublicAccommodationTypesController {
  constructor(private readonly accommodations: AccommodationsService) {}

  @Get()
  @Public()
  @ApiOperation({
    summary: 'List active accommodation types with active units',
  })
  @ApiSuccessExample(
    PublicAccommodationTypeListResponseDto,
    PUBLIC_ACCOMMODATION_TYPE_LIST_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: PublicAccommodationTypeListResponseDto,
  })
  list(): Promise<PublicAccommodationTypeListResponseDto> {
    return this.accommodations.listPublicTypes();
  }
}
