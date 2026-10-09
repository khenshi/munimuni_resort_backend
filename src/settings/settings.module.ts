import { MediaModule } from '../media/media.module';
import {
  PaymentAccountsController,
  PublicPaymentAccountsController,
} from './payment-accounts.controller';
import { PaymentAccountsService } from './payment-accounts.service';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

@Module({
  imports: [AuditModule, MediaModule],
  controllers: [
    SettingsController,
    PaymentAccountsController,
    PublicPaymentAccountsController,
  ],
  providers: [SettingsService, PaymentAccountsService],
  exports: [SettingsService, PaymentAccountsService],
})
export class SettingsModule {}
