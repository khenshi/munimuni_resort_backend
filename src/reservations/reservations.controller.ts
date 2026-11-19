import {
  Body,
  Controller,
  Get,
  HttpStatus,
  HttpCode,
  Param,
  Post,
  Query,
  GoneException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../auth/decorators/auth.decorators';
import {
  ApiGoneError,
  ApiNotFoundError,
  ApiRateLimitError,
  ApiConflictError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  CheckPackageAvailabilityQueryDto,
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
import { RETIRED_RESERVATION_CREATION_MESSAGE } from './reservation-checkout.constants';

@ApiTags('Public Reservations')
@Controller('public/packages')
export class PublicReservationAvailabilityController {
  constructor(private readonly reservations: ReservationsService) {}

  @Public()
  @Get(':slug/availability')
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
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
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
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
  @HttpCode(HttpStatus.GONE)
  @ApiOperation({
    summary: 'Retired unpaid reservation creation',
    deprecated: true,
    description: RETIRED_RESERVATION_CREATION_MESSAGE,
  })
  @ApiGoneError(RETIRED_RESERVATION_CREATION_MESSAGE)
  @ApiRateLimitError()
  create(): never {
    throw new GoneException(RETIRED_RESERVATION_CREATION_MESSAGE);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Look up a reservation by booking reference' })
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
}
