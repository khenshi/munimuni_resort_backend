import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import {
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  ROLE_EXAMPLE,
  ROLE_LIST_EXAMPLE,
} from '../common/http/swagger-success.examples';
import {
  RoleKeyParamsDto,
  RoleListResponseDto,
  RoleResponseDto,
  UpdateRolePermissionsDto,
} from './dto/roles.dto';
import { RolesService } from './roles.service';

@ApiTags('Roles')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermissions('roles:read')
  @ApiSuccessExample(RoleListResponseDto, ROLE_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: RoleListResponseDto })
  findAll(
    @CurrentUser() actor: AccessTokenPayload,
  ): Promise<RoleListResponseDto> {
    return this.roles.findAll(actor);
  }

  @Put(':key/permissions')
  @RequirePermissions('roles:update')
  @ApiValidationError()
  @ApiNotFoundError('Role or permission was not found')
  @ApiSuccessExample(RoleResponseDto, ROLE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: RoleResponseDto })
  updatePermissions(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: RoleKeyParamsDto,
    @Body() dto: UpdateRolePermissionsDto,
    @Req() request: Request,
  ): Promise<RoleResponseDto> {
    return this.roles.updatePermissions(
      actor,
      params.key,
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
