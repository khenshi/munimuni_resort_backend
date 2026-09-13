import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { SettingsModule } from '../settings/settings.module';
import { EquipmentRentalsController } from './equipment-rentals.controller';
import { EquipmentRentalOperationsService } from './equipment-rental-operations.service';
import { EquipmentRentalsService } from './equipment-rentals.service';
@Module({
  imports: [AuthModule, AuditModule, SettingsModule],
  controllers: [EquipmentRentalsController],
  providers: [EquipmentRentalsService, EquipmentRentalOperationsService],
})
export class EquipmentRentalsModule {}
