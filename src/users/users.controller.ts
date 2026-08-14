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
} from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload } from '../auth/auth.types';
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
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post()
  @RequirePermissions('users:create')
  @ZodResponse({ status: HttpStatus.CREATED, type: UserResponseDto })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateUserDto,
  ): Promise<UserResponseDto> {
    return this.users.create(actor, dto);
  }

  @Get()
  @RequirePermissions('users:read')
  @ZodResponse({ type: UserListResponseDto })
  findAll(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: ListUsersQueryDto,
  ): Promise<UserListResponseDto> {
    return this.users.findAll(actor, query);
  }

  @Get(':id')
  @RequirePermissions('users:read')
  @ZodResponse({ type: UserResponseDto })
  findOne(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: UserIdParamsDto,
  ): Promise<UserResponseDto> {
    return this.users.findOne(actor, params.id);
  }

  @Patch(':id')
  @RequirePermissions('users:update')
  @ZodResponse({ type: UserResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: UserIdParamsDto,
    @Body() dto: UpdateUserDto,
  ): Promise<UserResponseDto> {
    return this.users.update(actor, params.id, dto);
  }

  @Patch(':id/status')
  @RequirePermissions('users:suspend')
  @ZodResponse({ type: UserResponseDto })
  updateStatus(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: UserIdParamsDto,
    @Body() dto: UpdateUserStatusDto,
  ): Promise<UserResponseDto> {
    return this.users.updateStatus(actor, params.id, dto);
  }

  @Post(':id/reset-password')
  @RequirePermissions('users:reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  resetPassword(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: UserIdParamsDto,
    @Body() dto: ResetUserPasswordDto,
  ): Promise<void> {
    return this.users.resetPassword(actor, params.id, dto);
  }
}
