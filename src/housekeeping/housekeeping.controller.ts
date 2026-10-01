import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import {
  CurrentUser,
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
import { LiveSessionPermissionsGuard } from '../auth/guards/live-session-permissions.guard';
import {
  HOUSEKEEPING_ASSIGNEE_EXAMPLE,
  HOUSEKEEPING_TASK_EXAMPLE,
} from './housekeeping.examples';
import { HousekeepingService } from './housekeeping.service';
import {
  AssignHousekeepingTaskDto,
  HousekeepingAssigneeListQueryDto,
  HousekeepingAssigneeListResponseDto,
  CancelHousekeepingTaskDto,
  CreateHousekeepingTaskDto,
  HousekeepingTaskIdParamsDto,
  HousekeepingTaskListResponseDto,
  HousekeepingTaskResponseDto,
  ListHousekeepingTasksQueryDto,
} from './dto/housekeeping.dto';

@ApiTags('Housekeeping')
@ApiBearerAuth()
@UseGuards(LiveSessionPermissionsGuard)
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Housekeeping task or accommodation unit not found')
@Controller('housekeeping/tasks')
export class HousekeepingController {
  constructor(private readonly housekeeping: HousekeepingService) {}

  @Get()
  @RequirePermissions('housekeeping:read')
  @ApiOperation({ summary: 'List accommodation housekeeping tasks' })
  @ApiSuccessExample(HousekeepingTaskListResponseDto, {
    data: [HOUSEKEEPING_TASK_EXAMPLE],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  })
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingTaskListResponseDto })
  list(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: ListHousekeepingTasksQueryDto,
  ) {
    return this.housekeeping.list(actor, query);
  }

  @Get(':id')
  @RequirePermissions('housekeeping:read')
  @ApiOperation({ summary: 'View a housekeeping task' })
  @ApiSuccessExample(HousekeepingTaskResponseDto, HOUSEKEEPING_TASK_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingTaskResponseDto })
  get(@Param() params: HousekeepingTaskIdParamsDto) {
    return this.housekeeping.findOne(params.id);
  }

  @Post()
  @RequirePermissions('housekeeping:create')
  @ApiOperation({ summary: 'Create a manual housekeeping task' })
  @ApiConflictError('The accommodation unit already has open housekeeping work')
  @ApiSuccessExample(
    HousekeepingTaskResponseDto,
    HOUSEKEEPING_TASK_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: HousekeepingTaskResponseDto,
  })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateHousekeepingTaskDto,
    @Req() request: Request,
  ) {
    return this.housekeeping.createManual(actor, dto, this.context(request));
  }

  @Post(':id/claim')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('housekeeping:update')
  @ApiOperation({ summary: 'Claim an unassigned housekeeping task' })
  @ApiConflictError('The task is already assigned or no longer open')
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingTaskResponseDto })
  claim(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: HousekeepingTaskIdParamsDto,
    @Req() request: Request,
  ) {
    return this.housekeeping.claim(actor, params.id, this.context(request));
  }

  @Patch(':id/assignee')
  @RequirePermissions('housekeeping:assign')
  @ApiOperation({ summary: 'Assign or reassign a housekeeping task' })
  @ApiConflictError('The task is no longer open or the assignee is invalid')
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingTaskResponseDto })
  assign(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: HousekeepingTaskIdParamsDto,
    @Body() dto: AssignHousekeepingTaskDto,
    @Req() request: Request,
  ) {
    return this.housekeeping.assign(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('housekeeping:update')
  @ApiOperation({ summary: 'Start an assigned housekeeping task' })
  @ApiConflictError('The task cannot be started in its current state')
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingTaskResponseDto })
  start(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: HousekeepingTaskIdParamsDto,
    @Req() request: Request,
  ) {
    return this.housekeeping.start(actor, params.id, this.context(request));
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('housekeeping:update')
  @ApiOperation({ summary: 'Complete an in-progress housekeeping task' })
  @ApiConflictError('The task cannot be completed in its current state')
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingTaskResponseDto })
  complete(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: HousekeepingTaskIdParamsDto,
    @Req() request: Request,
  ) {
    return this.housekeeping.complete(actor, params.id, this.context(request));
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('housekeeping:cancel')
  @ApiOperation({ summary: 'Cancel open housekeeping work with a reason' })
  @ApiConflictError('The task is no longer open')
  @ZodResponse({ status: HttpStatus.OK, type: HousekeepingTaskResponseDto })
  cancel(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: HousekeepingTaskIdParamsDto,
    @Body() dto: CancelHousekeepingTaskDto,
    @Req() request: Request,
  ) {
    return this.housekeeping.cancel(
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

@ApiTags('Housekeeping')
@ApiBearerAuth()
@UseGuards(LiveSessionPermissionsGuard)
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Department not found or outside your management scope')
@Controller('housekeeping')
export class HousekeepingAssigneesController {
  constructor(private readonly housekeeping: HousekeepingService) {}

  @Get('assignees')
  @RequirePermissions('housekeeping:assign')
  @ApiOperation({
    summary:
      'List eligible housekeeping staff and current availability warnings',
  })
  @ApiSuccessExample(HousekeepingAssigneeListResponseDto, {
    data: [HOUSEKEEPING_ASSIGNEE_EXAMPLE],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  })
  @ZodResponse({
    status: HttpStatus.OK,
    type: HousekeepingAssigneeListResponseDto,
  })
  assignees(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: HousekeepingAssigneeListQueryDto,
  ) {
    return this.housekeeping.assignees(actor, query);
  }
}
