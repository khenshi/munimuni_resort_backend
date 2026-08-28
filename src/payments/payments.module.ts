import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PaymentsController } from './payments.controller';
import {
  PaymentActionsController,
  PaymentRefundActionsController,
} from './payment-actions.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [AuditModule],
  controllers: [
    PaymentsController,
    PaymentActionsController,
    PaymentRefundActionsController,
  ],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
