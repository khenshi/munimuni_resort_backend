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
import { PaymentSubmissionsService } from './payment-submissions.service';
import { PaymentSubmissionReviewController } from './payment-submission-review.controller';
import { PaymentSubmissionReviewService } from './payment-submission-review.service';
import { BookingPaymentRequestsService } from './booking-payment-requests.service';
import { PublicBookingPaymentRequestsController } from './public-booking-payment-requests.controller';

@Module({
  imports: [AuditModule, MediaModule, ReservationsModule],
  controllers: [
    PaymentsController,
    PaymentActionsController,
    PaymentRefundActionsController,
    PublicPaymentSubmissionsController,
    PaymentSubmissionReviewController,
    PublicBookingPaymentRequestsController,
  ],
  providers: [
    PaymentsService,
    PaymentSubmissionsService,
    PaymentSubmissionReviewService,
    BookingPaymentRequestsService,
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
