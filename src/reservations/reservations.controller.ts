import {
  Body,
  Controller,
  Get,
  HttpStatus,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../auth/decorators/auth.decorators';
import type { SessionContext } from '../auth/auth.types';
import {
  ApiNotFoundError,
  ApiRateLimitError,
  ApiConflictError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import type { Request } from 'express';
import {
  CheckPackageAvailabilityQueryDto,
  CreatePublicReservationDto,
  LookupPublicReservationDto,
  PackageAvailabilityParamsDto,
  PackageAvailabilityResponseDto,
  PublicReservationResponseDto,
  PublicReservationQuoteResponseDto,
  QuotePublicReservationDto,
} from './dto/reservations.dto';
import {
  PACKAGE_AVAILABILITY_EXAMPLE,
  PUBLIC_RESERVATION_EXAMPLE,
  PUBLIC_RESERVATION_QUOTE_EXAMPLE,
} from './reservations.examples';
import { ReservationsService } from './reservations.service';

@ApiTags('Public Reservations')
@Controller('public/packages')
export class PublicReservationAvailabilityController {
  constructor(private readonly reservations: ReservationsService) {}

  @Public()
  @Get(':slug/availability')
  @ApiOperation({ summary: 'Check package availability for selected dates' })
  @ApiValidationError()
  @ApiNotFoundError('Package not found')
  @ApiSuccessExample(
    PackageAvailabilityResponseDto,
    PACKAGE_AVAILABILITY_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: PackageAvailabilityResponseDto })
  checkAvailability(
    @Param() params: PackageAvailabilityParamsDto,
    @Query() query: CheckPackageAvailabilityQueryDto,
  ): Promise<PackageAvailabilityResponseDto> {
    return this.reservations.checkPackageAvailability(params.slug, query);
  }
}

@ApiTags('Public Reservations')
@Controller('public/reservations')
export class PublicReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('quote')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Estimate availability and authoritative pricing' })
  @ApiValidationError()
  @ApiNotFoundError('Package not found')
  @ApiConflictError('Package pricing is incomplete')
  @ApiRateLimitError()
  @ApiSuccessExample(
    PublicReservationQuoteResponseDto,
    PUBLIC_RESERVATION_QUOTE_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: PublicReservationQuoteResponseDto,
  })
  quote(
    @Body() dto: QuotePublicReservationDto,
  ): Promise<PublicReservationQuoteResponseDto> {
    return this.reservations.quotePublic(dto);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  @ApiOperation({ summary: 'Create a reservation without a customer account' })
  @ApiValidationError()
  @ApiNotFoundError('Package not found')
  @ApiConflictError('The package is unavailable or pricing is incomplete')
  @ApiRateLimitError()
  @ApiSuccessExample(
    PublicReservationResponseDto,
    PUBLIC_RESERVATION_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: PublicReservationResponseDto,
  })
  create(
    @Body() dto: CreatePublicReservationDto,
    @Req() request: Request,
  ): Promise<PublicReservationResponseDto> {
    return this.reservations.createPublic(dto, this.context(request));
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Look up a reservation by reference and email' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiRateLimitError()
  @ApiSuccessExample(PublicReservationResponseDto, PUBLIC_RESERVATION_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: PublicReservationResponseDto })
  lookup(
    @Body() dto: LookupPublicReservationDto,
  ): Promise<PublicReservationResponseDto> {
    return this.reservations.lookupPublic(dto);
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
