import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { VouchersController } from './vouchers.controller';
import { VouchersService } from './vouchers.service';
import { VoucherRedemptionsService } from './voucher-redemptions.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [VouchersController],
  providers: [VouchersService, VoucherRedemptionsService],
  exports: [VouchersService, VoucherRedemptionsService],
})
export class VouchersModule {}
