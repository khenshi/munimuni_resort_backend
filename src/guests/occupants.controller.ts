import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Put,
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
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { ReservationIdParamsDto } from '../reservations/dto/reservations.dto';
import { OCCUPANT_REGISTRATION_EXAMPLE } from '../reservations/reservations.examples';
import {
  OccupantRegistrationResponseDto,
  ReplaceReservationOccupantsDto,
} from './dto/occupants.dto';
import { OccupantsService } from './occupants.service';

@ApiTags('Reservation Occupants')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('reservations/:id/occupants')
export class OccupantsController {
  constructor(private readonly occupants: OccupantsService) {}

  @Get()
  @RequirePermissions('guests:read')
  @ApiOperation({ summary: 'View reservation occupant registration' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiSuccessExample(
    OccupantRegistrationResponseDto,
    OCCUPANT_REGISTRATION_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: OccupantRegistrationResponseDto })
  find(@Param() params: ReservationIdParamsDto) {
    return this.occupants.findByReservationId(params.id);
  }

  @Put()
  @RequirePermissions('guests:update')
  @ApiOperation({ summary: 'Replace the reservation occupant list' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiSuccessExample(
    OccupantRegistrationResponseDto,
    OCCUPANT_REGISTRATION_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: OccupantRegistrationResponseDto })
  replace(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ReservationIdParamsDto,
    @Body() dto: ReplaceReservationOccupantsDto,
    @Req() request: Request,
  ) {
    return this.occupants.replaceForStaff(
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
