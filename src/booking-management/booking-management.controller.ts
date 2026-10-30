import { ApiBody } from '@nestjs/swagger';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  bookingIdentityExample,
  bookingPreviewExample,
  bookingRequestExample,
  bookingDecisionExample,
  bookingDirectAmendmentExample,
  guestBookingChangeExample,
} from './booking-management.examples';
import {
  Body,
  ForbiddenException,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ZodResponse } from 'nestjs-zod';
import {
  CurrentUser,
  Public,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  ApiConflictError,
  ApiServiceUnavailableError,
  ApiUnauthorizedError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiRateLimitError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { BookingManagementService } from './booking-management.service';
import {
  BookingFeePolicyResponseDto,
  BookingChangeListQueryDto,
  BookingChangeParamsDto,
  BookingDecisionDto,
  BookingHoldDto,
  BookingHoldParamsDto,
  BookingRevisionsResponseDto,
  BookingOtpDto,
  BookingOtpResponseDto,
  BookingPreviewDto,
  BookingPreviewResponseDto,
  BookingTokenResponseDto,
  DirectBookingChangeDto,
  GuestBookingChangeListDto,
  GuestBookingChangeResponseDto,
  RejectBookingChangeDto,
  StaffBookingChangeListDto,
  StaffBookingChangeResponseDto,
  SubmitBookingChangeDto,
  VerifyBookingOtpDto,
} from './dto/booking-management.dto';

@ApiServiceUnavailableError(
  'Booking changes are disabled or email verification is unavailable',
)
@ApiUnauthorizedError('Booking management credential is invalid or expired')
@ApiTags('Guest Booking Management')
@ApiValidationError()
@ApiRateLimitError()
@ApiConflictError('Booking, request or preview is no longer eligible')
@Controller('public/booking-management')
export class PublicBookingManagementController {
  constructor(private readonly service: BookingManagementService) {}
  token(header?: string) {
    if (!header?.startsWith('Bearer '))
      throw new UnauthorizedException('Booking management token required');
    return header.slice(7);
  }
  @Public()
  @Get('fee-policy')
  @ApiHeader({
    name: 'Authorization',
    description: 'Bearer booking management token',
    required: true,
  })
  @ApiOperation({
    summary:
      'View guest booking fees before selecting a change or cancellation',
  })
  @ApiSuccessExample(BookingFeePolicyResponseDto, {
    currency: 'PHP',
    bookingChangeFee: '200.00',
    bookingCancellationFee: '500.00',
    approvalRequired: true,
  })
  @ZodResponse({ status: 200, type: BookingFeePolicyResponseDto })
  policy(@Headers('authorization') header: string) {
    return this.service.feePolicy(this.token(header));
  }
  @Public()
  @Post('otp')
  @HttpCode(202)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Request an email OTP for booking management' })
  @ZodResponse({ status: 202, type: BookingOtpResponseDto })
  @ApiBody({
    type: BookingOtpDto,
    examples: { request: { value: bookingIdentityExample } },
  })
  request(@Body() dto: BookingOtpDto) {
    return this.service.requestOtp(dto);
  }
  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Verify booking OTP and issue a 15-minute management token',
  })
  @ZodResponse({ status: 200, type: BookingTokenResponseDto })
  @ApiBody({
    type: VerifyBookingOtpDto,
    examples: {
      verify: { value: { ...bookingIdentityExample, otp: '012345' } },
    },
  })
  verify(@Body() dto: VerifyBookingOtpDto) {
    return this.service.verifyOtp(dto);
  }
  @Public()
  @Post('preview')
  @HttpCode(200)
  @ApiHeader({
    name: 'Authorization',
    description: 'Bearer booking management token',
    required: true,
  })
  @ApiOperation({
    summary:
      'Preview a proposed booking amendment or cancellation without holding inventory',
  })
  @ApiSuccessExample(BookingPreviewResponseDto, {
    previewToken: 'a'.repeat(64),
    expiresAt: '2030-01-01T00:15:00.000Z',
    bookingVersion: 0,
    kind: 'CANCELLATION',
    proposal: null,
    maximumRefund: '4500.00',
    balanceDue: '0.00',
    paymentOption: null,
    depositPercentage: null,
    requiredPayment: '0.00',
    paymentShortfall: '0.00',
    fullPaymentAmount: '0.00',
    acceptedPaymentAmounts: [],
    refundTimingOptions: [],
    refundTiming: null,
    submissionEligibility: {
      canSubmit: true,
      reason: 'OPEN',
      cutoffAt: null,
      serverNow: '2030-01-01T00:00:00.000Z',
    },
    feeQuote: {
      version: 2,
      configuredFee: '500.00',
      appliedFee: '500.00',
      refundableBeforeFee: '5000.00',
      revisedCharges: '0.00',
      revisedPayable: '0.00',
      netRefund: '4500.00',
      balanceDue: '0.00',
      availablePayments: '5000.00',
      paymentOption: null,
      depositPercentage: null,
      proposedDownpayment: '0.00',
      requiredPayment: '0.00',
      paymentShortfall: '0.00',
      fullPaymentAmount: '0.00',
      acceptedPaymentAmounts: [],
    },
  })
  @ZodResponse({ status: 200, type: BookingPreviewResponseDto })
  @ApiBody({
    type: BookingPreviewDto,
    examples: {
      amendment: { value: bookingPreviewExample },
      cancellation: { value: { kind: 'CANCELLATION' } },
    },
  })
  preview(
    @Headers('authorization') header: string,
    @Body() dto: BookingPreviewDto,
  ) {
    return this.service.preview(null, dto, this.token(header));
  }
  @Public()
  @Post('requests')
  @ApiHeader({
    name: 'Authorization',
    description: 'Bearer booking management token',
    required: true,
  })
  @ApiOperation({
    summary: 'Submit a booking change request for staff approval',
  })
  @ZodResponse({ status: 201, type: GuestBookingChangeResponseDto })
  @ApiBody({
    type: SubmitBookingChangeDto,
    examples: { request: { value: bookingRequestExample } },
  })
  @ApiSuccessExample(
    GuestBookingChangeResponseDto,
    guestBookingChangeExample,
    201,
  )
  submit(
    @Headers('authorization') header: string,
    @Body() dto: SubmitBookingChangeDto,
  ) {
    return this.service.submit(this.token(header), dto);
  }
  @Public()
  @Get('requests')
  @ApiHeader({
    name: 'Authorization',
    description: 'Bearer booking management token',
    required: true,
  })
  @ApiOperation({
    summary: 'View guest-safe booking request history and refund obligations',
  })
  @ZodResponse({ status: 200, type: GuestBookingChangeListDto })
  list(
    @Headers('authorization') header: string,
    @Query() query: BookingChangeListQueryDto,
  ) {
    return this.service.list(query, this.token(header));
  }
  @Public()
  @Post('requests/:id/withdraw')
  @HttpCode(200)
  @ApiHeader({
    name: 'Authorization',
    description: 'Bearer booking management token',
    required: true,
  })
  @ApiOperation({ summary: 'Withdraw an unresolved guest request' })
  @ZodResponse({ status: 200, type: GuestBookingChangeResponseDto })
  withdraw(
    @Headers('authorization') header: string,
    @Param() params: BookingChangeParamsDto,
  ) {
    return this.service.close(params.id, null, null, this.token(header));
  }
}

@ApiServiceUnavailableError('Booking changes are disabled')
@ApiTags('Booking Changes')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Booking or request not found')
@ApiConflictError('Booking, request or preview is stale or ineligible')
@Controller('booking-change-requests')
export class BookingRequestsController {
  constructor(private readonly service: BookingManagementService) {}
  @Get()
  @RequirePermissions('reservations:review_requests')
  @ApiOperation({ summary: 'List booking cancellation and amendment requests' })
  @ZodResponse({ status: 200, type: StaffBookingChangeListDto })
  list(@Query() query: BookingChangeListQueryDto) {
    return this.service.list(query);
  }
  @Get(':id')
  @RequirePermissions('reservations:review_requests')
  @ApiOperation({
    summary: 'View booking request details and internal history',
  })
  @ZodResponse({ status: 200, type: StaffBookingChangeResponseDto })
  find(@Param() p: BookingChangeParamsDto) {
    return this.service.findOne(p.id);
  }
  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions('reservations:review_requests')
  @ApiOperation({
    summary:
      'Approve the saved guest proposal with an agreed refund and required reason',
  })
  @ZodResponse({ status: 200, type: StaffBookingChangeResponseDto })
  @ApiBody({
    type: BookingDecisionDto,
    examples: { approve: { value: bookingDecisionExample } },
  })
  approve(
    @Param() p: BookingChangeParamsDto,
    @Body() d: BookingDecisionDto,
    @CurrentUser() a: AccessTokenPayload,
  ) {
    return this.service.apply(null, p.id, d, a.sub, undefined, a.permissions);
  }
  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions('reservations:review_requests')
  @ApiOperation({
    summary:
      'Reject an unresolved guest request with an internal reason and guest-safe message',
  })
  @ZodResponse({ status: 200, type: StaffBookingChangeResponseDto })
  reject(
    @Param() p: BookingChangeParamsDto,
    @Body() d: RejectBookingChangeDto,
    @CurrentUser() a: AccessTokenPayload,
  ) {
    return this.service.close(p.id, d, a.sub);
  }
}

@ApiServiceUnavailableError('Booking changes are disabled')
@ApiTags('Booking Changes')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiNotFoundError('Booking not found')
@ApiConflictError('Booking or preview is stale or ineligible')
@Controller('reservations')
export class StaffBookingChangesController {
  constructor(private readonly service: BookingManagementService) {}
  @Post(':id/change-preview')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Preview a staff booking change and financial outcome',
    description:
      'Requires reservations:amend for amendments or reservations:cancel for cancellation.',
  })
  @ZodResponse({ status: 200, type: BookingPreviewResponseDto })
  @ApiBody({
    type: BookingPreviewDto,
    examples: {
      amendment: { value: bookingPreviewExample },
      cancellation: { value: { kind: 'CANCELLATION' } },
    },
  })
  preview(
    @Param() p: BookingChangeParamsDto,
    @Body() d: BookingPreviewDto,
    @CurrentUser() a: AccessTokenPayload,
  ) {
    if (
      !a.permissions.includes(
        d.kind === 'CANCELLATION'
          ? 'reservations:cancel'
          : 'reservations:amend',
      )
    )
      throw new ForbiddenException('Insufficient booking change permission');
    return this.service.preview(p.id, d);
  }
  @Post(':id/amend')
  @HttpCode(200)
  @RequirePermissions('reservations:amend')
  @ApiOperation({ summary: 'Apply a staff amendment with a required reason' })
  @ZodResponse({ status: 200, type: StaffBookingChangeResponseDto })
  @ApiBody({
    type: DirectBookingChangeDto,
    examples: {
      apply: {
        value: bookingDirectAmendmentExample,
      },
    },
  })
  amend(
    @Param() p: BookingChangeParamsDto,
    @Body() d: DirectBookingChangeDto,
    @CurrentUser() a: AccessTokenPayload,
  ) {
    return this.service.apply(p.id, null, d, a.sub, 'AMENDMENT');
  }
  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('reservations:cancel')
  @ApiOperation({
    summary:
      'Cancel a booking with a required reason and agreed refund obligation',
  })
  @ZodResponse({ status: 200, type: StaffBookingChangeResponseDto })
  @ApiBody({
    type: DirectBookingChangeDto,
    examples: {
      apply: {
        value: { ...bookingDecisionExample, previewToken: 'a'.repeat(64) },
      },
    },
  })
  cancel(
    @Param() p: BookingChangeParamsDto,
    @Body() d: DirectBookingChangeDto,
    @CurrentUser() a: AccessTokenPayload,
  ) {
    return this.service.apply(p.id, null, d, a.sub, 'CANCELLATION');
  }
  @Post(':id/revision-hold')
  @HttpCode(200)
  @RequirePermissions('reservations:amend')
  @ApiOperation({
    summary: 'Mark a booking awaiting contact and block check-in',
  })
  @ZodResponse({ status: 200, type: StaffBookingChangeResponseDto })
  hold(
    @Param() p: BookingChangeParamsDto,
    @Body() d: BookingHoldDto,
    @CurrentUser() a: AccessTokenPayload,
  ) {
    return this.service.hold(p.id, d, a.sub);
  }
  @Post(':id/revision-hold/:changeId/dismiss')
  @HttpCode(200)
  @RequirePermissions('reservations:amend')
  @ApiOperation({
    summary: 'Dismiss an awaiting-contact hold with a required reason',
  })
  @ZodResponse({ status: 200, type: StaffBookingChangeResponseDto })
  dismiss(
    @Param() p: BookingHoldParamsDto,
    @Body() d: RejectBookingChangeDto,
    @CurrentUser() a: AccessTokenPayload,
  ) {
    return this.service.dismissHold(p.id, p.changeId, d, a.sub);
  }
  @Get(':id/revisions')
  @RequirePermissions('reservations:amend')
  @ApiOperation({ summary: 'View immutable staff booking revisions' })
  @ZodResponse({ status: 200, type: BookingRevisionsResponseDto })
  revisions(@Param() p: BookingChangeParamsDto) {
    return this.service.revisions(p.id);
  }
}
