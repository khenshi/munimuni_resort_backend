import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { SessionContext } from '../auth/auth.types';
import { Public } from '../auth/decorators/auth.decorators';
import {
  ApiNotFoundError,
  ApiRateLimitError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { OCCUPANT_REGISTRATION_EXAMPLE } from '../reservations/reservations.examples';
import {
  LookupPublicOccupantsDto,
  OccupantRegistrationResponseDto,
  ReplacePublicOccupantsDto,
} from './dto/occupants.dto';
import { OccupantsService } from './occupants.service';

@ApiTags('Public Reservation Occupants')
@Controller('public/reservations/occupants')
export class PublicOccupantsController {
  constructor(private readonly occupants: OccupantsService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Retrieve a reservation guest list' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiRateLimitError()
  @ApiSuccessExample(
    OccupantRegistrationResponseDto,
    OCCUPANT_REGISTRATION_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: OccupantRegistrationResponseDto })
  lookup(@Body() dto: LookupPublicOccupantsDto) {
    return this.occupants.findPublic(dto);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Put()
  @ApiOperation({ summary: 'Replace a reservation guest list' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiRateLimitError()
  @ApiSuccessExample(
    OccupantRegistrationResponseDto,
    OCCUPANT_REGISTRATION_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: OccupantRegistrationResponseDto })
  replace(@Body() dto: ReplacePublicOccupantsDto, @Req() request: Request) {
    return this.occupants.replacePublic(dto, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
