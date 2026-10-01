import { HrisAccessGuard } from './hris-access.guard';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { HrisService } from './hris.service';
import { StaffController } from './staff.controller';
import { HrisController } from './hris.controller';
import { HrisMeController } from './hris-me.controller';

@Module({
  imports: [AuditModule],
  controllers: [StaffController, HrisMeController, HrisController],
  providers: [HrisService, HrisAccessGuard],
})
export class HrisModule {}
