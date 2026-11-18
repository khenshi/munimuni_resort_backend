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
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiExtraModels,
  ApiResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { Request } from 'express';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  ReservationIdParamsDto,
  StaffReservationResponseDto,
} from './dto/reservations.dto';
import {
  StayConflictResponseDto,
  StayActionDto,
  StayReadinessResponseDto,
} from './dto/reservation-stays.dto';
import { ReservationStaysService } from './reservation-stays.service';
import {
  STAY_READINESS_EXAMPLE,
  CHECKED_IN_RESERVATION_EXAMPLE,
  CHECKED_OUT_RESERVATION_EXAMPLE,
} from './reservation-stays.examples';

const stayConflict = {
  status: HttpStatus.CONFLICT,
  description: 'Stay readiness conflict with stable blocker codes',
  content: {
    'application/json': {
      schema: { $ref: getSchemaPath(StayConflictResponseDto) },
      example: {
        statusCode: 409,
        error: 'Conflict',
        message: 'Reservation is not ready for this stay action',
        blockers: ['UNIT_OCCUPIED'],
      },
    },
  },
};

@ApiTags('Reservation Stays')
@ApiExtraModels(StayConflictResponseDto)
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Reservation not found')
@Controller('reservations/:id')
export class ReservationStaysController {
  constructor(private readonly stays: ReservationStaysService) {}
  @Get('stay-readiness')
  @RequirePermissions('reservations:read')
  @ApiOperation({
    summary: 'Inspect current arrival/departure readiness',
    description:
      'Advisory only; actions recheck saved times, occupants, verified payments and physical occupancy under locks.',
  })
  @ApiSuccessExample(StayReadinessResponseDto, STAY_READINESS_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: StayReadinessResponseDto })
  readiness(@Param() params: ReservationIdParamsDto) {
    return this.stays.readiness(params.id);
  }

  @Post('check-in')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('reservations:check-in')
  @ApiOperation({
    summary: 'Record arrival using server time',
    description:
      'Requires a confirmed booking, full verified payment, complete guests, saved arrival/departure limits and valid free units. Submit staff-edited LINEN issue quantities from stay readiness; zero is allowed when stock is unavailable. Repeats preserve original attendance.',
  })
  @ApiResponse(stayConflict)
  @ApiSuccessExample(
    StaffReservationResponseDto,
    CHECKED_IN_RESERVATION_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: StaffReservationResponseDto })
  checkIn(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ReservationIdParamsDto,
    @Body() dto: StayActionDto,
    @Req() req: Request,
  ) {
    return this.stays.checkIn(actor, params.id, dto, this.context(req));
  }
  @Post('check-out')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('reservations:check-out')
  @ApiOperation({
    summary: 'Record departure using server time',
    description:
      'Requires an active stay, complete guests, zero verified booking balance and no unreturned equipment or unpaid rental charges. Early/overdue departure keeps saved dates/prices and scheduled blocking; only current occupancy is released.',
  })
  @ApiResponse(stayConflict)
  @ApiSuccessExample(
    StaffReservationResponseDto,
    CHECKED_OUT_RESERVATION_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: StaffReservationResponseDto })
  checkOut(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ReservationIdParamsDto,
    @Body() dto: StayActionDto,
    @Req() req: Request,
  ) {
    return this.stays.checkOut(actor, params.id, dto, this.context(req));
  }
  private context(req: Request): SessionContext {
    const agent = req.headers['user-agent'];
    return {
      ipAddress: req.ip,
      userAgent: typeof agent === 'string' ? agent : undefined,
    };
  }
}
