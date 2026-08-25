import { Controller, Get, HttpStatus, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../auth/decorators/auth.decorators';
import {
  ApiNotFoundError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  CheckPackageAvailabilityQueryDto,
  PackageAvailabilityParamsDto,
  PackageAvailabilityResponseDto,
} from './dto/reservations.dto';
import { PACKAGE_AVAILABILITY_EXAMPLE } from './reservations.examples';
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
