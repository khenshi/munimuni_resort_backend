import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { HRIS_EXAMPLES } from './hris.examples';
import { UseGuards } from '@nestjs/common';
import { HrisAccessGuard } from './hris-access.guard';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  ApiProtectedErrors,
  ApiValidationError,
  ApiConflictError,
  ApiNotFoundError,
} from '../common/http/swagger-error.decorators';
import { HrisService } from './hris.service';
import * as D from './dto/hris.dto';

@ApiTags('Staff')
@ApiBearerAuth()
@UseGuards(HrisAccessGuard)
@ApiProtectedErrors()
@ApiValidationError()
@ApiConflictError('Conflicting operation or stale revision')
@ApiNotFoundError('Record not found or outside your access boundary')
@Controller('staff')
export class StaffController {
  constructor(private readonly hris: HrisService) {}
  @Post('')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(D.StaffResponseDto, HRIS_EXAMPLES['StaffResponseDto'], 201)
  @ZodResponse({ status: 201, type: D.StaffResponseDto })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: D.CreateStaffDto,
  ) {
    return this.hris.createStaff(actor, dto);
  }
  @Get('')
  @RequirePermissions('staff:read')
  @ApiSuccessExample(D.StaffListDto, HRIS_EXAMPLES['StaffListDto'], 200)
  @ZodResponse({ status: 200, type: D.StaffListDto })
  list(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: D.StaffQueryDto,
  ) {
    return this.hris.listStaff(actor, query);
  }
  @Get(':id')
  @RequirePermissions('staff:read')
  @ApiSuccessExample(D.StaffResponseDto, HRIS_EXAMPLES['StaffResponseDto'], 200)
  @ZodResponse({ status: 200, type: D.StaffResponseDto })
  get(@CurrentUser() actor: AccessTokenPayload, @Param() params: D.IdDto) {
    return this.hris.getStaff(actor, params.id);
  }
  @Patch(':id')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(D.StaffResponseDto, HRIS_EXAMPLES['StaffResponseDto'], 200)
  @ZodResponse({ status: 200, type: D.StaffResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.UpdateStaffDto,
  ) {
    return this.hris.updateStaff(actor, params.id, dto);
  }
  @Patch(':id/user')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(D.StaffResponseDto, HRIS_EXAMPLES['StaffResponseDto'], 200)
  @ZodResponse({ status: 200, type: D.StaffResponseDto })
  link(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.LinkStaffDto,
  ) {
    return this.hris.link(actor, params.id, dto);
  }
  @Post(':id/employment')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(D.StaffResponseDto, HRIS_EXAMPLES['StaffResponseDto'], 201)
  @ZodResponse({ status: 201, type: D.StaffResponseDto })
  employment(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.EmploymentDto,
  ) {
    return this.hris.employment(actor, params.id, dto);
  }
  @Get(':id/history')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(D.StaffHistoryDto, HRIS_EXAMPLES['StaffHistoryDto'], 200)
  @ZodResponse({ status: 200, type: D.StaffHistoryDto })
  history(@CurrentUser() actor: AccessTokenPayload, @Param() params: D.IdDto) {
    return this.hris.history(actor, params.id);
  }
}
