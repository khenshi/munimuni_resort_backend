import { ApproveOnlinePaymentDto } from '../settings/dto/payment-accounts.dto';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { Request } from 'express';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  ApiBadGatewayError,
  ApiConflictError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { BookingPaymentRequestReviewService } from './booking-payment-request-review.service';
import { ReplaceReservationAssignmentsDto } from '../reservations/dto/reservations.dto';
import {
  BookingPaymentRequestIdParamsDto,
  ListBookingPaymentRequestsQueryDto,
  RejectBookingPaymentRequestDto,
  StaffBookingPaymentRequestListResponseDto,
  StaffBookingPaymentRequestResponseDto,
} from './dto/booking-payment-requests.dto';
import {
  BOOKING_PAYMENT_APPROVED_EXAMPLE,
  BOOKING_PAYMENT_REJECTED_EXAMPLE,
  BOOKING_PAYMENT_REVIEW_EXAMPLE,
  BOOKING_PAYMENT_REVIEW_QUEUE_EXAMPLE,
} from './booking-payment-request-review.examples';

@ApiTags('Booking Payment Review')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiBadGatewayError('Private media access failed')
@RequirePermissions('payments:review')
@Controller('booking-payment-requests')
export class BookingPaymentRequestReviewController {
  constructor(private readonly reviews: BookingPaymentRequestReviewService) {}

  @Get()
  @ApiOperation({ summary: 'List booking payment requests by review status' })
  @ApiValidationError()
  @ApiSuccessExample(
    StaffBookingPaymentRequestListResponseDto,
    BOOKING_PAYMENT_REVIEW_QUEUE_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: StaffBookingPaymentRequestListResponseDto,
  })
  findAll(
    @Query() query: ListBookingPaymentRequestsQueryDto,
  ): Promise<StaffBookingPaymentRequestListResponseDto> {
    return this.reviews.findAll(query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'View booking details, held units, and private payment proof',
  })
  @ApiValidationError()
  @ApiNotFoundError('Payment request not found')
  @ApiSuccessExample(
    StaffBookingPaymentRequestResponseDto,
    BOOKING_PAYMENT_REVIEW_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: StaffBookingPaymentRequestResponseDto,
  })
  findOne(
    @Param() params: BookingPaymentRequestIdParamsDto,
  ): Promise<StaffBookingPaymentRequestResponseDto> {
    return this.reviews.findOne(params.id);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Verify full payment and create a confirmed reservation',
    description:
      'Approval attests that the saved full booking amount was received. Only pending-review requests with valid holds can be approved. Repeating an approval returns the original result.',
  })
  @ApiValidationError()
  @ApiNotFoundError('Payment request not found')
  @ApiConflictError(
    'Request needs reconciliation, was rejected, or has invalid held units',
  )
  @ApiSuccessExample(
    StaffBookingPaymentRequestResponseDto,
    BOOKING_PAYMENT_APPROVED_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: StaffBookingPaymentRequestResponseDto,
  })
  approve(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: BookingPaymentRequestIdParamsDto,
    @Body() dto: ApproveOnlinePaymentDto,
    @Req() request: Request,
  ): Promise<StaffBookingPaymentRequestResponseDto> {
    return this.reviews.approve(actor, params.id, dto, this.context(request));
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reject a proof and release its review hold',
    description:
      'Records a rejection reason and preserves payment evidence. It does not issue a refund. Repeating rejection with the same reason returns the original result.',
  })
  @ApiValidationError()
  @ApiNotFoundError('Payment request not found')
  @ApiConflictError('Request was approved or rejected with a different reason')
  @ApiSuccessExample(
    StaffBookingPaymentRequestResponseDto,
    BOOKING_PAYMENT_REJECTED_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: StaffBookingPaymentRequestResponseDto,
  })
  reject(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: BookingPaymentRequestIdParamsDto,
    @Body() dto: RejectBookingPaymentRequestDto,
    @Req() request: Request,
  ): Promise<StaffBookingPaymentRequestResponseDto> {
    return this.reviews.reject(actor, params.id, dto, this.context(request));
  }

  @Put(':id/assignments')
  @RequirePermissions('reservations:assign')
  @ApiOperation({ summary: 'Replace units held by a pending booking request' })
  @ApiValidationError()
  @ApiNotFoundError('Payment request not found')
  @ApiConflictError(
    'The request is no longer pending or an accommodation unit is unavailable',
  )
  @ApiSuccessExample(
    StaffBookingPaymentRequestResponseDto,
    BOOKING_PAYMENT_REVIEW_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: StaffBookingPaymentRequestResponseDto,
  })
  replaceAssignments(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: BookingPaymentRequestIdParamsDto,
    @Body() dto: ReplaceReservationAssignmentsDto,
    @Req() request: Request,
  ): Promise<StaffBookingPaymentRequestResponseDto> {
    return this.reviews.replaceAssignments(
      actor,
      params.id,
      dto,
      this.context(request),
    );
  }

  private context(request: Request): SessionContext {
    return { ipAddress: request.ip, userAgent: request.headers['user-agent'] };
  }
}
