import {
  Body,
  Controller,
  Get,
  HttpStatus,
  HttpCode,
  Param,
  Post,
  Req,
  Query,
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
import { EquipmentRentalOperationsService } from './equipment-rental-operations.service';
import { EquipmentRentalsService } from './equipment-rentals.service';
import {
  EquipmentRentalListResponseDto,
  ListEquipmentRentalsQueryDto,
  EquipmentRentalAvailabilityDto,
  EquipmentRentalIdDto,
  EquipmentRentalResponseDto,
  IssueEquipmentRentalDto,
  AddEquipmentRentalChargeDto,
  ExtendEquipmentRentalDto,
  RecordEquipmentRentalPaymentDto,
  ReturnEquipmentRentalDto,
  VoidEquipmentRentalPaymentDto,
  EquipmentRentalPaymentParamsDto,
} from './dto/equipment-rentals.dto';
import {
  RENTAL_EXAMPLE,
  RENTAL_AVAILABILITY_EXAMPLE,
  RETURNED_RENTAL_EXAMPLE,
  CHARGED_RENTAL_EXAMPLE,
  SETTLED_RENTAL_EXAMPLE,
  VOIDED_RENTAL_EXAMPLE,
  EXTENDED_RENTAL_EXAMPLE,
} from './equipment-rentals.examples';
@ApiTags('Equipment Rentals')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Equipment rental, type or reservation not found')
@Controller('equipment-rentals')
export class EquipmentRentalsController {
  constructor(
    private readonly rentals: EquipmentRentalsService,
    private readonly operations: EquipmentRentalOperationsService,
  ) {}
  @Get()
  @RequirePermissions('rentals:read')
  @ApiOperation({
    summary: 'List active, overdue or historical equipment rentals',
    description:
      'All filters apply before pagination/counting. overdue=true selects ISSUED rentals at or past dueAt; false selects ISSUED rentals before dueAt. Dates filter inclusive saved Manila service dates. Search matches rental reference or saved equipment name. Returned history retains independent rental debt.',
  })
  @ApiSuccessExample(EquipmentRentalListResponseDto, {
    data: [RENTAL_EXAMPLE],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  })
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentRentalListResponseDto })
  findAll(@Query() query: ListEquipmentRentalsQueryDto) {
    return this.rentals.findAll(query);
  }
  @Get('availability/:id')
  @RequirePermissions('rentals:read')
  @ApiOperation({
    summary: 'Inspect immediate equipment rental capacity',
    description:
      'Non-binding operational capacity and catalog rate; creates no hold. rentable reflects active type status only; operating hours and stock are reported separately. Inactive entries return zero availableQuantity and a null rate. Issuance rechecks hours, capacity and guest eligibility.',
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
  @Post(':id/return')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('rentals:return')
  @ApiOperation({
    summary: 'Record a full physical rental return',
    description:
      'All assigned individual assets require condition assessments; quantity rentals can record damagedQuantity. Partial returns are rejected. Returns are allowed after closing, release only owned inventory and retain unpaid charges. Retry the same key/details.',
  })
  @ApiConflictError('Rental return ownership or request conflict')
  @ApiSuccessExample(EquipmentRentalResponseDto, RETURNED_RENTAL_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentRentalResponseDto })
  returnRental(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentRentalIdDto,
    @Body() dto: ReturnEquipmentRentalDto,
    @Req() req: Request,
  ) {
    return this.operations.returnRental(
      actor,
      params.id,
      dto,
      this.context(req),
    );
  }

  @Post(':id/charges')
  @RequirePermissions('rentals:charges')
  @ApiOperation({
    summary: 'Assess an extra rental charge with a staff reason',
    description:
      'Requires a checked-in linked stay. Charges are separate from booking payments and must settle before stay checkout. No automatic late/damage charge is calculated.',
  })
  @ApiConflictError('Rental charge or stay conflict')
  @ApiSuccessExample(
    EquipmentRentalResponseDto,
    CHARGED_RENTAL_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: EquipmentRentalResponseDto })
  addCharge(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentRentalIdDto,
    @Body() dto: AddEquipmentRentalChargeDto,
    @Req() req: Request,
  ) {
    return this.operations.addCharge(actor, params.id, dto, this.context(req));
  }

  @Post(':id/payments')
  @RequirePermissions('rentals:payments')
  @ApiOperation({
    summary: 'Record payment for the full outstanding rental balance',
    description:
      'Staff attest received payment. Partial payments and overpayments reject; after-closing settlement is allowed for a checked-in linked stay.',
  })
  @ApiConflictError('Rental payment or stay conflict')
  @ApiSuccessExample(
    EquipmentRentalResponseDto,
    SETTLED_RENTAL_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: EquipmentRentalResponseDto })
  recordPayment(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentRentalIdDto,
    @Body() dto: RecordEquipmentRentalPaymentDto,
    @Req() req: Request,
  ) {
    return this.operations.recordPayment(
      actor,
      params.id,
      dto,
      this.context(req),
    );
  }

  @Post(':id/payments/:paymentId/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('rentals:void-payment')
  @ApiOperation({
    summary: 'Void an incorrect rental payment with a reason',
    description:
      'Retains payment history and restores debt; does not refund funds or remove purchased time. Requires a checked-in linked stay. Retries preserve original void metadata.',
  })
  @ApiConflictError('Rental payment correction or stay conflict')
  @ApiSuccessExample(EquipmentRentalResponseDto, VOIDED_RENTAL_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: EquipmentRentalResponseDto })
  voidPayment(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentRentalPaymentParamsDto,
    @Body() dto: VoidEquipmentRentalPaymentDto,
    @Req() req: Request,
  ) {
    return this.operations.voidPayment(
      actor,
      params.id,
      params.paymentId,
      dto,
      this.context(req),
    );
  }

  @Post(':id/extensions')
  @RequirePermissions('rentals:issue', 'rentals:payments')
  @ApiOperation({
    summary: 'Fully prepay a timed rental extension',
    description:
      'Requires an active, settled timed rental before its current due time. Current catalog rate and expectedDueAt must match. Whole blocks extend from current due time, respecting saved/current same-day hours; daily/per-use rentals cannot extend.',
  })
  @ApiConflictError(
    'Rental extension time, rate, payment or ownership conflict',
  )
  @ApiSuccessExample(
    EquipmentRentalResponseDto,
    EXTENDED_RENTAL_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: EquipmentRentalResponseDto })
  extend(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentRentalIdDto,
    @Body() dto: ExtendEquipmentRentalDto,
    @Req() req: Request,
  ) {
    return this.operations.extend(actor, params.id, dto, this.context(req));
  }

  private context(req: Request) {
    return {
      ipAddress: req.ip,
      userAgent:
        typeof req.headers['user-agent'] === 'string'
          ? req.headers['user-agent']
          : undefined,
    };
  }
}
