import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import { ApiProtectedErrors } from '../common/http/swagger-error.decorators';
import { RoleListResponseDto } from './dto/roles.dto';
import { RolesService } from './roles.service';

@ApiTags('Roles')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermissions('roles:read')
  @ZodResponse({ type: RoleListResponseDto })
  findAll(
    @CurrentUser() actor: AccessTokenPayload,
  ): Promise<RoleListResponseDto> {
    return this.roles.findAll(actor);
  }
}
