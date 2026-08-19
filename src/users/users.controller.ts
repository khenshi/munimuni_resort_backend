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
} from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { Request } from 'express';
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
import {
  USER_EXAMPLE,
  USER_LIST_EXAMPLE,
} from '../common/http/swagger-success.examples';
import {
  CreateUserDto,
  ListUsersQueryDto,
  ResetUserPasswordDto,
  UpdateUserDto,
  UpdateUserStatusDto,
  UserIdParamsDto,
  UserListResponseDto,
  UserResponseDto,
} from './dto/users.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post()
  @RequirePermissions('users:create')
  @ApiValidationError()
  @ApiConflictError('Email is already in use')
  @ApiSuccessExample(UserResponseDto, USER_EXAMPLE, HttpStatus.CREATED)
  @ZodResponse({ status: HttpStatus.CREATED, type: UserResponseDto })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateUserDto,
    @Req() request: Request,
  ): Promise<UserResponseDto> {
    return this.users.create(actor, dto, this.auditContext(request));
  }

  @Get()
  @RequirePermissions('users:read')
  @ApiValidationError()
  @ApiSuccessExample(UserListResponseDto, USER_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: UserListResponseDto })
  findAll(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: ListUsersQueryDto,
  ): Promise<UserListResponseDto> {
    return this.users.findAll(actor, query);
  }

  @Get(':id')
  @RequirePermissions('users:read')
  @ApiValidationError()
  @ApiNotFoundError('User was not found or is outside the management boundary')
  @ApiSuccessExample(UserResponseDto, USER_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: UserResponseDto })
  findOne(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: UserIdParamsDto,
  ): Promise<UserResponseDto> {
    return this.users.findOne(actor, params.id);
  }

  @Patch(':id')
  @RequirePermissions('users:update')
  @ApiValidationError()
  @ApiNotFoundError('User was not found or is outside the management boundary')
  @ApiConflictError('Email conflict or final-superadmin protection')
  @ApiSuccessExample(UserResponseDto, USER_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: UserResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: UserIdParamsDto,
    @Body() dto: UpdateUserDto,
    @Req() request: Request,
  ): Promise<UserResponseDto> {
    return this.users.update(actor, params.id, dto, this.auditContext(request));
  }

  @Patch(':id/status')
  @RequirePermissions('users:suspend')
  @ApiValidationError()
  @ApiNotFoundError('User was not found or is outside the management boundary')
  @ApiConflictError('The final active superadmin must remain active')
  @ApiSuccessExample(UserResponseDto, USER_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: UserResponseDto })
  updateStatus(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: UserIdParamsDto,
    @Body() dto: UpdateUserStatusDto,
    @Req() request: Request,
  ): Promise<UserResponseDto> {
    return this.users.updateStatus(
      actor,
      params.id,
      dto,
      this.auditContext(request),
    );
  }

  @Post(':id/reset-password')
  @RequirePermissions('users:reset-password')
  @ApiValidationError()
  @ApiNotFoundError('User was not found or is outside the management boundary')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  resetPassword(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: UserIdParamsDto,
    @Body() dto: ResetUserPasswordDto,
    @Req() request: Request,
  ): Promise<void> {
    return this.users.resetPassword(
      actor,
      params.id,
      dto,
      this.auditContext(request),
    );
  }

  private auditContext(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
