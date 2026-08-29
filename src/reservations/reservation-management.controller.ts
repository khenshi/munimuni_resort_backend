import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import {
  CurrentUser,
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
  ListReservationsQueryDto,
  CreatePublicReservationDto,
  ExtendPaymentDeadlineDto,
  ReplaceReservationAssignmentsDto,
  ReservationIdParamsDto,
  StaffReservationListResponseDto,
  StaffReservationResponseDto,
  UpdateReservationNotesDto,
  UpdateReservationStatusDto,
} from './dto/reservations.dto';
import { ReservationManagementService } from './reservation-management.service';
import { ReservationsService } from './reservations.service';
import {
  STAFF_RESERVATION_EXAMPLE,
  STAFF_RESERVATION_LIST_EXAMPLE,
} from './reservations.examples';

@ApiTags('Reservations')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('reservations')
export class ReservationManagementController {
  constructor(
    private readonly reservations: ReservationManagementService,
    private readonly booking: ReservationsService,
  ) {}

  @Post()
  @RequirePermissions('reservations:create')
  @ApiOperation({ summary: 'Create a reservation on behalf of a customer' })
  @ApiValidationError()
  @ApiNotFoundError('Package not found')
  @ApiConflictError('The package is unavailable or pricing is incomplete')
  @ApiSuccessExample(
    StaffReservationResponseDto,
    STAFF_RESERVATION_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: StaffReservationResponseDto,
  })
  async create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreatePublicReservationDto,
    @Req() request: Request,
  ): Promise<StaffReservationResponseDto> {
    const id = await this.booking.createStaff(
      actor,
      dto,
      this.context(request),
    );
    return this.reservations.findOne(id);
  }

  @Get()
  @RequirePermissions('reservations:read')
  @ApiOperation({ summary: 'List and filter reservations for staff' })
  @ApiValidationError()
  @ApiSuccessExample(
    StaffReservationListResponseDto,
    STAFF_RESERVATION_LIST_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: StaffReservationListResponseDto,
  })
  findAll(
    @Query() query: ListReservationsQueryDto,
  ): Promise<StaffReservationListResponseDto> {
    return this.reservations.findAll(query);
  }

  @Get(':id')
  @RequirePermissions('reservations:read')
  @ApiOperation({ summary: 'View reservation details for staff' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiSuccessExample(StaffReservationResponseDto, STAFF_RESERVATION_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: StaffReservationResponseDto })
  findOne(
    @Param() params: ReservationIdParamsDto,
  ): Promise<StaffReservationResponseDto> {
    return this.reservations.findOne(params.id);
  }

  @Patch(':id/status')
  @RequirePermissions('reservations:update')
  @ApiOperation({ summary: 'Apply an allowed reservation status transition' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiConflictError('No matching accommodation units are available')
  @ApiSuccessExample(StaffReservationResponseDto, STAFF_RESERVATION_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: StaffReservationResponseDto })
  updateStatus(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ReservationIdParamsDto,
    @Body() dto: UpdateReservationStatusDto,
    @Req() request: Request,
  ): Promise<StaffReservationResponseDto> {
    return this.reservations.updateStatus(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }

  @Patch(':id/notes')
  @RequirePermissions('reservations:update')
  @ApiOperation({ summary: 'Replace staff-only reservation notes' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiSuccessExample(StaffReservationResponseDto, STAFF_RESERVATION_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: StaffReservationResponseDto })
  updateNotes(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ReservationIdParamsDto,
    @Body() dto: UpdateReservationNotesDto,
    @Req() request: Request,
  ): Promise<StaffReservationResponseDto> {
    return this.reservations.updateNotes(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }

  @Post(':id/payment-deadline')
  @RequirePermissions('payments:review')
  @ApiOperation({ summary: 'Extend a pending reservation payment deadline' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiSuccessExample(StaffReservationResponseDto, STAFF_RESERVATION_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: StaffReservationResponseDto })
  extendPaymentDeadline(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ReservationIdParamsDto,
    @Body() dto: ExtendPaymentDeadlineDto,
    @Req() request: Request,
  ): Promise<StaffReservationResponseDto> {
    return this.reservations.extendPaymentDeadline(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }

  @Put(':id/assignments')
  @RequirePermissions('reservations:assign')
  @ApiOperation({ summary: 'Replace assigned physical accommodation units' })
  @ApiValidationError()
  @ApiNotFoundError('Reservation not found')
  @ApiConflictError('An accommodation unit has an overlapping assignment')
  @ApiSuccessExample(StaffReservationResponseDto, STAFF_RESERVATION_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: StaffReservationResponseDto })
  replaceAssignments(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ReservationIdParamsDto,
    @Body() dto: ReplaceReservationAssignmentsDto,
    @Req() request: Request,
  ): Promise<StaffReservationResponseDto> {
    return this.reservations.replaceAssignments(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
