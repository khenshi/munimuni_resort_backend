import {
  Body,
  BadRequestException,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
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
  HOUSEKEEPING_MOVEMENT_REQUEST_EXAMPLES,
  HOUSEKEEPING_MATERIAL_EXAMPLE,
  HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE,
} from './housekeeping-inventory.examples';
import { HousekeepingInventoryService } from './housekeeping-inventory.service';
import {
  InventoryLocationListResponseDto,
  ListInventoryLocationsQueryDto,
  CreateHousekeepingMaterialDto,
  CreateHousekeepingMaterialUnitDto,
  CreateHousekeepingMaterialMovementDto,
  HousekeepingMaterialIdParamsDto,
  HousekeepingMaterialListResponseDto,
  HousekeepingMaterialMovementListResponseDto,
  HousekeepingMaterialMovementResponseDto,
  HousekeepingMaterialBalanceListResponseDto,
  HousekeepingMaterialResponseDto,
  HousekeepingMaterialUnitListResponseDto,
  HousekeepingMaterialUnitResponseDto,
  ListHousekeepingMaterialMovementsQueryDto,
  ListHousekeepingMaterialBalancesQueryDto,
  ListHousekeepingMaterialsQueryDto,
  ListHousekeepingMaterialUnitsQueryDto,
  UpdateHousekeepingMaterialDto,
  UpdateHousekeepingMaterialUnitDto,
} from './dto/housekeeping-inventory.dto';

@ApiTags('Housekeeping Material Units')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Material unit not found')
@Controller('housekeeping/material-units')
export class HousekeepingMaterialUnitsController {
  constructor(private readonly inventory: HousekeepingInventoryService) {}

  @Get()
  @RequirePermissions('housekeeping:read')
  @ApiOperation({ summary: 'List units of measure for housekeeping materials' })
  @ZodResponse({
    status: HttpStatus.OK,
    type: HousekeepingMaterialUnitListResponseDto,
  })
  list(@Query() query: ListHousekeepingMaterialUnitsQueryDto) {
    return this.inventory.listMaterialUnits(query);
  }

  @Get(':id')
  @RequirePermissions('housekeeping:read')
  @ZodResponse({
    status: HttpStatus.OK,
    type: HousekeepingMaterialUnitResponseDto,
  })
  get(@Param() params: HousekeepingMaterialIdParamsDto) {
    return this.inventory.getMaterialUnit(params.id);
  }

  @Post()
  @RequirePermissions('housekeeping:configure')
  @ApiOperation({ summary: 'Create a unit of measure' })
  @ApiConflictError('Material unit code is already in use')
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingMaterialUnitResponseDto,
  })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingMaterialUnitDto,
    @Req() request: Request,
  ) {
    return this.inventory.createMaterialUnit(actor, dto, this.context(request));
  }

  @Patch(':id')
  @RequirePermissions('housekeeping:configure')
  @ApiOperation({ summary: 'Update or deactivate a unit of measure' })
  @ApiConflictError('The material unit update conflicts with existing records')
  @ZodResponse({
    status: HttpStatus.OK,
    type: HousekeepingMaterialUnitResponseDto,
  })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: HousekeepingMaterialIdParamsDto,
    @Body() dto: UpdateHousekeepingMaterialUnitDto,
    @Req() request: Request,
  ) {
    return this.inventory.updateMaterialUnit(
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

@ApiTags('Housekeeping Materials')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Housekeeping material or movement not found')
@Controller('housekeeping/materials')
export class HousekeepingMaterialsController {
  constructor(private readonly inventory: HousekeepingInventoryService) {}

  @Get()
  @RequirePermissions('housekeeping-inventory:read')
  @ApiOperation({ summary: 'List housekeeping materials and stock state' })
  @ApiSuccessExample(HousekeepingMaterialListResponseDto, {
    data: [HOUSEKEEPING_MATERIAL_EXAMPLE],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  })
  @ZodResponse({
    status: HttpStatus.OK,
    type: HousekeepingMaterialListResponseDto,
  })
  list(@Query() query: ListHousekeepingMaterialsQueryDto) {
    return this.inventory.listMaterials(query);
  }

  @Get(':id')
  @RequirePermissions('housekeeping-inventory:read')
  @ApiOperation({ summary: 'View a housekeeping material' })
  @ApiSuccessExample(
    HousekeepingMaterialResponseDto,
    HOUSEKEEPING_MATERIAL_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingMaterialResponseDto })
  get(@Param() params: HousekeepingMaterialIdParamsDto) {
    return this.inventory.getMaterial(params.id);
  }

  @Post()
  @RequirePermissions('housekeeping-inventory:manage')
  @ApiOperation({ summary: 'Create a housekeeping material with zero stock' })
  @ApiConflictError('Material SKU is already in use')
  @ApiSuccessExample(
    HousekeepingMaterialResponseDto,
    HOUSEKEEPING_MATERIAL_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingMaterialResponseDto,
  })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingMaterialDto,
    @Req() request: Request,
  ) {
    return this.inventory.createMaterial(actor, dto, this.context(request));
  }

  @Patch(':id')
  @RequirePermissions('housekeeping-inventory:manage')
  @ApiOperation({ summary: 'Update material metadata or status' })
  @ApiConflictError(
    'Material cannot be deactivated while available or in-use stock remains',
  )
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingMaterialResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: HousekeepingMaterialIdParamsDto,
    @Body() dto: UpdateHousekeepingMaterialDto,
    @Req() request: Request,
  ) {
    return this.inventory.updateMaterial(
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

@ApiTags('Housekeeping Material Movements')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Housekeeping material, task, or movement not found')
@Controller('housekeeping/material-movements')
export class HousekeepingMaterialMovementsController {
  constructor(private readonly inventory: HousekeepingInventoryService) {}

  @Get()
  @RequirePermissions('housekeeping-inventory:read')
  @ApiOperation({ summary: 'List immutable housekeeping material movements' })
  @ApiQuery({
    name: 'createdByName',
    required: false,
    type: String,
    description:
      'Case-insensitive search across creator first and last names. Every whitespace-separated word must match either name field.',
    example: 'Juan Dela Cruz',
  })
  @ApiSuccessExample(HousekeepingMaterialMovementListResponseDto, {
    data: [HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  })
  @ZodResponse({
    status: HttpStatus.OK,
    type: HousekeepingMaterialMovementListResponseDto,
  })
  list(@Query() query: ListHousekeepingMaterialMovementsQueryDto) {
    return this.inventory.listMovements(query);
  }

  @Get(':id')
  @RequirePermissions('housekeeping-inventory:read')
  @ApiOperation({ summary: 'View a material movement' })
  @ApiSuccessExample(
    HousekeepingMaterialMovementResponseDto,
    HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: HousekeepingMaterialMovementResponseDto,
  })
  get(@Param() params: HousekeepingMaterialIdParamsDto) {
    return this.inventory.getMovement(params.id);
  }

  @Post('stock-in')
  @RequirePermissions('housekeeping-inventory:stock-in')
  @ApiOperation({ summary: 'Record incoming housekeeping material stock' })
  @ApiConflictError('The stock-in request conflicts with current inventory')
  @ApiSuccessExample(
    HousekeepingMaterialMovementResponseDto,
    HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingMaterialMovementResponseDto,
  })
  stockIn(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingMaterialMovementDto,
    @Req() request: Request,
  ) {
    return this.postExpected(actor, dto, 'STOCK_IN', request);
  }

  @Post('issue')
  @ApiBody({
    type: CreateHousekeepingMaterialMovementDto,
    examples: { issue: HOUSEKEEPING_MOVEMENT_REQUEST_EXAMPLES.issue },
  })
  @RequirePermissions('housekeeping-inventory:issue')
  @ApiOperation({ summary: 'Issue materials for housekeeping use' })
  @ApiConflictError(
    'The issue conflicts with current inventory or stock is insufficient',
  )
  @ApiSuccessExample(
    HousekeepingMaterialMovementResponseDto,
    HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingMaterialMovementResponseDto,
  })
  issue(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingMaterialMovementDto,
    @Req() request: Request,
  ) {
    return this.postExpected(actor, dto, 'ISSUE', request);
  }

  @Post('return')
  @ApiBody({
    type: CreateHousekeepingMaterialMovementDto,
    examples: { return: HOUSEKEEPING_MOVEMENT_REQUEST_EXAMPLES.return },
  })
  @RequirePermissions('housekeeping-inventory:return')
  @ApiOperation({
    summary:
      'Return outstanding reusable or unused consumable materials to stock',
  })
  @ApiConflictError(
    'The source location balance is insufficient or the material is inactive',
  )
  @ApiSuccessExample(
    HousekeepingMaterialMovementResponseDto,
    HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingMaterialMovementResponseDto,
  })
  returnToStock(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingMaterialMovementDto,
    @Req() request: Request,
  ) {
    return this.postExpected(actor, dto, 'RETURN_TO_STOCK', request);
  }

  @Post('consume')
  @ApiBody({
    type: CreateHousekeepingMaterialMovementDto,
    examples: { consume: HOUSEKEEPING_MOVEMENT_REQUEST_EXAMPLES.consume },
  })
  @RequirePermissions('housekeeping-inventory:issue')
  @ApiOperation({
    summary: 'Record consumption of issued consumable materials',
  })
  @ApiConflictError(
    'The source location balance is insufficient, the material is inactive, or the idempotency key conflicts',
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingMaterialMovementResponseDto,
  })
  consume(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingMaterialMovementDto,
    @Req() request: Request,
  ) {
    return this.postExpected(actor, dto, 'CONSUME', request);
  }

  @Post('transfer')
  @ApiBody({
    type: CreateHousekeepingMaterialMovementDto,
    examples: { transfer: HOUSEKEEPING_MOVEMENT_REQUEST_EXAMPLES.transfer },
  })
  @RequirePermissions('housekeeping-inventory:issue')
  @ApiOperation({
    summary:
      'Move issued reusable materials between rooms and processing locations',
  })
  @ApiConflictError(
    'The source location balance is insufficient, the material is inactive, or the idempotency key conflicts',
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingMaterialMovementResponseDto,
  })
  transfer(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingMaterialMovementDto,
    @Req() request: Request,
  ) {
    return this.postExpected(actor, dto, 'TRANSFER', request);
  }

  @Post('dispose')
  @ApiBody({
    type: CreateHousekeepingMaterialMovementDto,
    examples: { dispose: HOUSEKEEPING_MOVEMENT_REQUEST_EXAMPLES.dispose },
  })
  @RequirePermissions('housekeeping-inventory:adjust')
  @ApiOperation({
    summary: 'Dispose of issued damaged or lost materials with a reason',
  })
  @ApiConflictError(
    'The source location balance is insufficient, the material is inactive, or the idempotency key conflicts',
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingMaterialMovementResponseDto,
  })
  dispose(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingMaterialMovementDto,
    @Req() request: Request,
  ) {
    return this.postExpected(actor, dto, 'DISPOSE', request);
  }

  @Post('adjustment')
  @RequirePermissions('housekeeping-inventory:adjust')
  @ApiOperation({ summary: 'Correct stock with a reason' })
  @ApiConflictError('The adjustment conflicts with current inventory')
  @ApiSuccessExample(
    HousekeepingMaterialMovementResponseDto,
    HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingMaterialMovementResponseDto,
  })
  adjustment(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingMaterialMovementDto,
    @Req() request: Request,
  ) {
    if (dto.type !== 'ADJUSTMENT_IN' && dto.type !== 'ADJUSTMENT_OUT') {
      throw new BadRequestException(
        'Adjustment endpoint requires an adjustment movement',
      );
    }
    return this.inventory.createMovement(actor, dto, this.context(request));
  }

  private postExpected(
    actor: AccessTokenPayload,
    dto: CreateHousekeepingMaterialMovementDto,
    expected:
      | 'STOCK_IN'
      | 'ISSUE'
      | 'RETURN_TO_STOCK'
      | 'CONSUME'
      | 'TRANSFER'
      | 'DISPOSE',
    request: Request,
  ) {
    if (dto.type !== expected) {
      throw new BadRequestException(
        `This endpoint requires a ${expected} movement`,
      );
    }
    return this.inventory.createMovement(actor, dto, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}

@ApiTags('Housekeeping Material Balances')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Housekeeping material balance not found')
@Controller('housekeeping/material-balances')
export class HousekeepingMaterialBalancesController {
  constructor(private readonly inventory: HousekeepingInventoryService) {}

  @Get()
  @RequirePermissions('housekeeping-inventory:read')
  @ApiOperation({
    summary:
      'List current positive material balances by room or processing location',
  })
  @ZodResponse({
    status: HttpStatus.OK,
    type: HousekeepingMaterialBalanceListResponseDto,
  })
  list(@Query() query: ListHousekeepingMaterialBalancesQueryDto) {
    return this.inventory.listBalances(query);
  }
}
@ApiTags('Inventory Locations')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('housekeeping/inventory-locations')
export class HousekeepingInventoryLocationsController {
  constructor(private readonly inventory: HousekeepingInventoryService) {}
  @Get()
  @RequirePermissions('housekeeping-inventory:read')
  @ZodResponse({
    status: HttpStatus.OK,
    type: InventoryLocationListResponseDto,
  })
  list(@Query() query: ListInventoryLocationsQueryDto) {
    return this.inventory.listLocations(query);
  }
}
