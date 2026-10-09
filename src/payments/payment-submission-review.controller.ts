import { ApproveOnlinePaymentDto } from '../settings/dto/payment-accounts.dto';
import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  ListPaymentSubmissionsQueryDto,
  PaymentSubmissionIdParamsDto,
  RejectPaymentSubmissionDto,
  StaffPaymentSubmissionListResponseDto,
  StaffPaymentSubmissionResponseDto,
} from './dto/payment-submissions.dto';
import {
  APPROVED_PAYMENT_SUBMISSION_EXAMPLE,
  PAYMENT_SUBMISSION_QUEUE_EXAMPLE,
  PAYMENT_SUBMISSION_REVIEW_EXAMPLE,
  REJECTED_PAYMENT_SUBMISSION_EXAMPLE,
} from './payment-submission-review.examples';
import { PaymentSubmissionReviewService } from './payment-submission-review.service';

@ApiTags('Payment Submissions')
@ApiBearerAuth()
@ApiProtectedErrors()
@RequirePermissions('payments:review')
@Controller('payment-submissions')
export class PaymentSubmissionReviewController {
  constructor(private readonly reviews: PaymentSubmissionReviewService) {}

  @Get()
  @ApiOperation({ summary: 'List the staff payment-proof review queue' })
  @ApiValidationError()
  @ApiSuccessExample(
    StaffPaymentSubmissionListResponseDto,
    PAYMENT_SUBMISSION_QUEUE_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: StaffPaymentSubmissionListResponseDto,
  })
  findAll(
    @Query() query: ListPaymentSubmissionsQueryDto,
  ): Promise<StaffPaymentSubmissionListResponseDto> {
    return this.reviews.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'View a payment submission and private proof' })
  @ApiValidationError()
  @ApiNotFoundError('Payment submission not found')
  @ApiSuccessExample(
    StaffPaymentSubmissionResponseDto,
    PAYMENT_SUBMISSION_REVIEW_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: StaffPaymentSubmissionResponseDto,
  })
  findOne(
    @Param() params: PaymentSubmissionIdParamsDto,
  ): Promise<StaffPaymentSubmissionResponseDto> {
    return this.reviews.findOne(params.id);
  }

  @Post(':id/approve')
  @ApiOperation({ summary: 'Approve a proof and create a verified payment' })
  @ApiValidationError()
  @ApiNotFoundError('Payment submission not found')
  @ApiConflictError('Payment submission was already reviewed')
  @ApiSuccessExample(
    StaffPaymentSubmissionResponseDto,
    APPROVED_PAYMENT_SUBMISSION_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: StaffPaymentSubmissionResponseDto,
  })
  approve(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PaymentSubmissionIdParamsDto,
    @Body() dto: ApproveOnlinePaymentDto,
    @Req() request: Request,
  ): Promise<StaffPaymentSubmissionResponseDto> {
    return this.reviews.approve(actor, params.id, dto, this.context(request));
  }

  @Post(':id/reject')
  @ApiOperation({ summary: 'Reject a payment proof with a reason' })
  @ApiValidationError()
  @ApiNotFoundError('Payment submission not found')
  @ApiConflictError('Payment submission was already reviewed')
  @ApiSuccessExample(
    StaffPaymentSubmissionResponseDto,
    REJECTED_PAYMENT_SUBMISSION_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.CREATED,
    type: StaffPaymentSubmissionResponseDto,
  })
  reject(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PaymentSubmissionIdParamsDto,
    @Body() dto: RejectPaymentSubmissionDto,
    @Req() request: Request,
  ): Promise<StaffPaymentSubmissionResponseDto> {
    return this.reviews.reject(actor, params.id, dto, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
