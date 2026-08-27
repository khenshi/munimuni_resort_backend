import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { GuestProfilesService } from './guest-profiles.service';
import { GuestsController } from './guests.controller';
import { GuestsService } from './guests.service';
import { OccupantsController } from './occupants.controller';
import { OccupantsService } from './occupants.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [GuestsController, OccupantsController],
  providers: [GuestProfilesService, GuestsService, OccupantsService],
  exports: [GuestProfilesService, OccupantsService],
})
export class GuestsModule {}
