import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { GuestProfilesService } from './guest-profiles.service';

@Module({
  imports: [AuditModule],
  providers: [GuestProfilesService],
  exports: [GuestProfilesService],
})
export class GuestsModule {}
