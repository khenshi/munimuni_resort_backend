import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { MediaModule } from '../media/media.module';
import { PaymentsController } from './payments.controller';
import {
  PaymentActionsController,
  PaymentRefundActionsController,
} from './payment-actions.controller';
import { PaymentsService } from './payments.service';
import { PublicPaymentSubmissionsController } from './public-payment-submissions.controller';
import { PaymentSubmissionsService } from './payment-submissions.service';

@Module({
  imports: [AuditModule, MediaModule],
  controllers: [
    PaymentsController,
    PaymentActionsController,
    PaymentRefundActionsController,
    PublicPaymentSubmissionsController,
  ],
  providers: [PaymentsService, PaymentSubmissionsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
