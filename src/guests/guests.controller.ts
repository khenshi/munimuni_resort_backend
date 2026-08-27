import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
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
  GUEST_PROFILE_DETAIL_EXAMPLE,
  GUEST_PROFILE_EXAMPLE,
  GUEST_PROFILE_LIST_EXAMPLE,
} from '../common/http/swagger-success.examples';
import {
  GuestIdParamsDto,
  GuestProfileDetailResponseDto,
  GuestProfileListResponseDto,
  GuestProfileResponseDto,
  ListGuestsQueryDto,
  UpdateGuestProfileDto,
} from './dto/guests.dto';
import { GuestsService } from './guests.service';

@ApiTags('Guests')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('guests')
export class GuestsController {
  constructor(private readonly guests: GuestsService) {}

  @Get()
  @RequirePermissions('guests:read')
  @ApiOperation({ summary: 'Search and paginate guest profiles' })
  @ApiValidationError()
  @ApiSuccessExample(GuestProfileListResponseDto, GUEST_PROFILE_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: GuestProfileListResponseDto })
  findAll(
    @Query() query: ListGuestsQueryDto,
  ): Promise<GuestProfileListResponseDto> {
    return this.guests.findAll(query);
  }

  @Get(':id')
  @RequirePermissions('guests:read')
  @ApiOperation({ summary: 'View a guest profile and reservation history' })
  @ApiValidationError()
  @ApiNotFoundError('Guest profile not found')
  @ApiSuccessExample(
    GuestProfileDetailResponseDto,
    GUEST_PROFILE_DETAIL_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: GuestProfileDetailResponseDto })
  findOne(
    @Param() params: GuestIdParamsDto,
  ): Promise<GuestProfileDetailResponseDto> {
    return this.guests.findOne(params.id);
  }

  @Patch(':id')
  @RequirePermissions('guests:update')
  @ApiOperation({ summary: 'Correct canonical guest profile details' })
  @ApiValidationError()
  @ApiNotFoundError('Guest profile not found')
  @ApiConflictError('Another guest profile uses this email and phone')
  @ApiSuccessExample(GuestProfileResponseDto, GUEST_PROFILE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: GuestProfileResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: GuestIdParamsDto,
    @Body() dto: UpdateGuestProfileDto,
    @Req() request: Request,
  ): Promise<GuestProfileResponseDto> {
    return this.guests.update(actor, params.id, dto, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
