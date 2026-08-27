import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { GuestProfilesService } from './guest-profiles.service';
import { GuestsController } from './guests.controller';
import { GuestsService } from './guests.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [GuestsController],
  providers: [GuestProfilesService, GuestsService],
  exports: [GuestProfilesService],
})
export class GuestsModule {}
