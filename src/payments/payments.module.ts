import { SettingsModule } from '../settings/settings.module';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { MediaModule } from '../media/media.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { PaymentsController } from './payments.controller';
import {
  PaymentActionsController,
  PaymentRefundActionsController,
} from './payment-actions.controller';
import { PaymentsService } from './payments.service';
import { PublicPaymentSubmissionsController } from './public-payment-submissions.controller';
import { PublicBookingChangePaymentController } from './public-booking-change-payment.controller';
import { PaymentSubmissionsService } from './payment-submissions.service';
import { PaymentSubmissionReviewController } from './payment-submission-review.controller';
import { PaymentSubmissionReviewService } from './payment-submission-review.service';
import { BookingPaymentRequestsService } from './booking-payment-requests.service';
import { PublicBookingPaymentRequestsController } from './public-booking-payment-requests.controller';
import { BookingPaymentRequestReviewService } from './booking-payment-request-review.service';
import { BookingPaymentRequestReviewController } from './booking-payment-request-review.controller';
import { AdditionalChargesController } from './additional-charges.controller';
import { AdditionalChargesService } from './additional-charges.service';
import { CheckoutHoldsService } from './checkout-holds.service';
import { PublicCheckoutHoldsController } from './public-checkout-holds.controller';
import { StaffCheckoutHoldsController } from './staff-checkout-holds.controller';
import { BookingChangePaymentController } from './booking-change-payment.controller';
import { StaffCheckoutHoldsService } from './staff-checkout-holds.service';

@Module({
  imports: [AuditModule, MediaModule, ReservationsModule, SettingsModule],
  controllers: [
    PaymentsController,
    PaymentActionsController,
    PaymentRefundActionsController,
    PublicPaymentSubmissionsController,
    PublicBookingChangePaymentController,
    PaymentSubmissionReviewController,
    PublicBookingPaymentRequestsController,
    BookingPaymentRequestReviewController,
    AdditionalChargesController,
    PublicCheckoutHoldsController,
    StaffCheckoutHoldsController,
    BookingChangePaymentController,
  ],
  providers: [
    PaymentsService,
    PaymentSubmissionsService,
    PaymentSubmissionReviewService,
    BookingPaymentRequestsService,
    BookingPaymentRequestReviewService,
    AdditionalChargesService,
    CheckoutHoldsService,
    StaffCheckoutHoldsService,
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
