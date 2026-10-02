import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { Request } from 'express';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ResourceIdParamsDto } from './dto/accommodations.dto';
import {
  ConfirmUnitDeactivationDto,
  UnitDeactivationPreviewDto,
  UnitDeactivationResultDto,
} from './dto/unit-deactivation.dto';
import { UnitDeactivationService } from './unit-deactivation.service';

@ApiTags('Accommodation Units')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('accommodation-units')
export class UnitDeactivationController {
  constructor(private readonly deactivation: UnitDeactivationService) {}

  @Get(':id/deactivation-preview')
  @RequirePermissions('accommodations:read', 'reservations:read')
  @ApiOperation({
    summary:
      'Preview physical-unit deactivation without changing or holding inventory',
  })
  @ApiNotFoundError('Accommodation unit not found')
  @ApiValidationError()
  @ZodResponse({ status: HttpStatus.OK, type: UnitDeactivationPreviewDto })
  preview(@Param() params: ResourceIdParamsDto) {
    return this.deactivation.preview(params.id);
  }

  @Post(':id/deactivate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('accommodations:update', 'reservations:assign')
  @ApiOperation({
    summary:
      'Revalidate approved replacements and deactivate a physical unit atomically',
  })
  @ApiNotFoundError('Accommodation unit not found')
  @ApiValidationError()
  @ApiConflictError(
    'Preview changed, unit occupied, or replacement assignments unresolved/unavailable',
  )
  @ZodResponse({ status: HttpStatus.OK, type: UnitDeactivationResultDto })
  confirm(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ResourceIdParamsDto,
    @Body() dto: ConfirmUnitDeactivationDto,
    @Req() request: Request,
  ) {
    const userAgent = request.headers['user-agent'];
    return this.deactivation.confirm(actor, params.id, dto, {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    });
  }
}
