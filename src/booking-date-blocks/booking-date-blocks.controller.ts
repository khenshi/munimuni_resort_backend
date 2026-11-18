import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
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
import {
  BookingDateBlockListResponseDto,
  BookingDateBlockParamsDto,
  BookingDateBlockResponseDto,
  CreateBookingDateBlockDto,
  ListBookingDateBlocksQueryDto,
} from './dto/booking-date-blocks.dto';
import { BookingDateBlocksService } from './booking-date-blocks.service';

@ApiTags('Booking Date Blocks')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('booking-date-blocks')
@RequirePermissions('reservations:block-dates')
export class BookingDateBlocksController {
  constructor(private readonly blocks: BookingDateBlocksService) {}

  @Get()
  @ApiOperation({ summary: 'List booking date blocks' })
  @ZodResponse({ status: HttpStatus.OK, type: BookingDateBlockListResponseDto })
  findAll(@Query() query: ListBookingDateBlocksQueryDto) {
    return this.blocks.findAll(query);
  }

  @Post()
  @ApiOperation({ summary: 'Block a date range for new bookings' })
  @ApiValidationError()
  @ApiConflictError(
    'Dates overlap an active booking block, reservation, checkout hold, or booking-change hold',
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: BookingDateBlockResponseDto,
  })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateBookingDateBlockDto,
    @Req() request: Request,
  ) {
    return this.blocks.create(actor, dto, this.context(request));
  }

  @Post(':id/deactivate')
  @ApiOperation({ summary: 'Reopen a blocked date range for booking' })
  @ApiNotFoundError('Booking date block not found')
  @ZodResponse({ status: HttpStatus.OK, type: BookingDateBlockResponseDto })
  deactivate(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: BookingDateBlockParamsDto,
    @Req() request: Request,
  ) {
    return this.blocks.deactivate(actor, params.id, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
