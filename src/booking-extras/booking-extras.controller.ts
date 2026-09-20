import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import {
  CurrentUser,
  Public,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  BOOKING_EXTRA_EXAMPLE,
  BOOKING_EXTRA_LIST_EXAMPLE,
  PUBLIC_BOOKING_EXTRA_LIST_EXAMPLE,
} from './booking-extras.examples';
import { BookingExtrasService } from './booking-extras.service';
import {
  BookingExtraIdParamsDto,
  BookingExtraListResponseDto,
  BookingExtraResponseDto,
  CreateBookingExtraDto,
  ListBookingExtrasQueryDto,
  ListPublicBookingExtrasQueryDto,
  PublicBookingExtraListResponseDto,
  UpdateBookingExtraDto,
} from './dto/booking-extras.dto';

@ApiTags('Booking Extras')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('booking-extras')
export class BookingExtrasController {
  constructor(private readonly extras: BookingExtrasService) {}

  @Post()
  @RequirePermissions('booking-extras:create')
  @ApiOperation({ summary: 'Create a booking extra' })
  @ApiValidationError()
  @ApiConflictError('Booking extra name or slug is already in use')
  @ApiSuccessExample(
    BookingExtraResponseDto,
    BOOKING_EXTRA_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: BookingExtraResponseDto })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreateBookingExtraDto,
    @Req() request: Request,
  ) {
    return this.extras.create(actor, dto, this.context(request));
  }

  @Get()
  @RequirePermissions('booking-extras:read')
  @ApiOperation({ summary: 'List booking extras for staff' })
  @ApiValidationError()
  @ApiSuccessExample(BookingExtraListResponseDto, BOOKING_EXTRA_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: BookingExtraListResponseDto })
  findAll(@Query() query: ListBookingExtrasQueryDto) {
    return this.extras.findAll(query);
  }

  @Get(':id')
  @RequirePermissions('booking-extras:read')
  @ApiNotFoundError('Booking extra not found')
  @ApiSuccessExample(BookingExtraResponseDto, BOOKING_EXTRA_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: BookingExtraResponseDto })
  findOne(@Param() params: BookingExtraIdParamsDto) {
    return this.extras.findOne(params.id);
  }

  @Patch(':id')
  @RequirePermissions('booking-extras:update')
  @ApiValidationError()
  @ApiNotFoundError('Booking extra not found')
  @ApiConflictError('Booking extra name or slug is already in use')
  @ApiSuccessExample(BookingExtraResponseDto, BOOKING_EXTRA_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: BookingExtraResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: BookingExtraIdParamsDto,
    @Body() dto: UpdateBookingExtraDto,
    @Req() request: Request,
  ) {
    return this.extras.update(actor, params.id, dto, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}

@ApiTags('Public Booking Extras')
@Controller('public/booking-extras')
export class PublicBookingExtrasController {
  constructor(private readonly extras: BookingExtrasService) {}
  @Public()
  @Get()
  @ApiOperation({ summary: 'List active booking extras for a package type' })
  @ApiValidationError()
  @ApiSuccessExample(
    PublicBookingExtraListResponseDto,
    PUBLIC_BOOKING_EXTRA_LIST_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: PublicBookingExtraListResponseDto,
  })
  findAll(@Query() query: ListPublicBookingExtrasQueryDto) {
    return this.extras.findPublic(query.packageType);
  }
}
