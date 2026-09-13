import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { Request } from 'express';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { EquipmentRentalsService } from './equipment-rentals.service';
import {
  EquipmentRentalAvailabilityDto,
  EquipmentRentalIdDto,
  EquipmentRentalResponseDto,
  IssueEquipmentRentalDto,
} from './dto/equipment-rentals.dto';
import {
  RENTAL_EXAMPLE,
  RENTAL_AVAILABILITY_EXAMPLE,
} from './equipment-rentals.examples';
@ApiTags('Equipment Rentals')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Equipment rental, type or reservation not found')
@Controller('equipment-rentals')
export class EquipmentRentalsController {
  constructor(private readonly rentals: EquipmentRentalsService) {}
  @Get('availability/:id')
  @RequirePermissions('rentals:read')
  @ApiOperation({
    summary: 'Inspect immediate equipment rental capacity',
    description:
      'Non-binding operational capacity and catalog rate; creates no hold. Availability is advisory; issuance rechecks hours, capacity and guest eligibility.',
  })
  @ApiSuccessExample(
    EquipmentRentalAvailabilityDto,
    RENTAL_AVAILABILITY_EXAMPLE,
  )
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentRentalAvailabilityDto })
  availability(@Param() params: EquipmentRentalIdDto) {
    return this.rentals.availability(params.id);
  }
  @Get(':id')
  @RequirePermissions('rentals:read')
  @ApiOperation({
    summary: 'Read a rental and its independent payment balance',
  })
  @ApiSuccessExample(EquipmentRentalResponseDto, RENTAL_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentRentalResponseDto })
  findOne(@Param() params: EquipmentRentalIdDto) {
    return this.rentals.findOne(params.id);
  }
  @Post()
  @RequirePermissions('rentals:issue', 'rentals:payments')
  @ApiOperation({
    summary: 'Issue fully paid equipment to a checked-in stay',
    description:
      'Staff confirms received payment. Exact full amount, current expected rate, operating hours and free equipment are required. Submission atomically records rental payment and inventory ownership. Repeating the same key/details preserves the original issuance; different details conflict.',
  })
  @ApiBody({
    type: IssueEquipmentRentalDto,
    examples: {
      timedRental: {
        value: {
          reservationId: RENTAL_EXAMPLE.reservationId,
          equipmentTypeId: RENTAL_EXAMPLE.equipmentTypeId,
          quantity: 1,
          blocks: 1,
          equipmentAssetIds: [],
          expectedRate: RENTAL_AVAILABILITY_EXAMPLE.rate,
          payment: { amount: '50.00', method: 'CASH' },
          idempotencyKey: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
        },
      },
    },
  })
  @ApiConflictError('Stay, rate, hours, payment or inventory conflict')
  @ApiSuccessExample(
    EquipmentRentalResponseDto,
    RENTAL_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: EquipmentRentalResponseDto })
  issue(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: IssueEquipmentRentalDto,
    @Req() req: Request,
  ) {
    return this.rentals.issue(actor, dto, {
      ipAddress: req.ip,
      userAgent:
        typeof req.headers['user-agent'] === 'string'
          ? req.headers['user-agent']
          : undefined,
    });
  }
}
