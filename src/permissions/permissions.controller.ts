import { Controller, Get, HttpStatus } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import { ApiProtectedErrors } from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { PERMISSION_LIST_EXAMPLE } from '../common/http/swagger-success.examples';
import { PermissionListResponseDto } from './dto/permissions.dto';
import { PermissionsService } from './permissions.service';

@ApiTags('Permissions')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}

  @Get()
  @RequirePermissions('permissions:read')
  @ApiSuccessExample(PermissionListResponseDto, PERMISSION_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: PermissionListResponseDto })
  findAll(
    @CurrentUser() actor: AccessTokenPayload,
  ): Promise<PermissionListResponseDto> {
    return this.permissions.findAll(actor);
  }
}
