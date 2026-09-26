import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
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
  ReservationAdditionalChargeParamsDto,
  AdditionalChargeListResponseDto,
  AdditionalChargeResponseDto,
  CreateAdditionalChargeDto,
  DeclineAdditionalChargeDto,
} from './dto/additional-charges.dto';
import { AdditionalChargesService } from './additional-charges.service';

@ApiTags('Reservation Additional Charges')
@ApiBearerAuth()
@Controller('reservations/:id/additional-charges')
@RequirePermissions('reservations:update')
export class AdditionalChargesController {
  constructor(private readonly charges: AdditionalChargesService) {}

  @Get()
  @ZodResponse({ status: HttpStatus.OK, type: AdditionalChargeListResponseDto })
  list(@Param() params: ReservationAdditionalChargeParamsDto) {
    return this.charges.list(params.id);
  }

  @Post()
  @ApiOperation({ summary: 'Record an approved arrival additional charge' })
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: AdditionalChargeResponseDto,
  })
  add(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ReservationAdditionalChargeParamsDto,
    @Body() dto: CreateAdditionalChargeDto,
    @Req() request: Request,
  ) {
    return this.charges.add(actor, params.id, dto, this.context(request));
  }

  @Post('decline')
  @ApiOperation({ summary: 'Audit a declined arrival additional charge' })
  decline(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ReservationAdditionalChargeParamsDto,
    @Body() dto: DeclineAdditionalChargeDto,
    @Req() request: Request,
  ) {
    return this.charges.decline(actor, params.id, dto, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
