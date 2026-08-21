import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import {
  EquipmentCategoriesController,
  EquipmentTypesController,
} from './equipment.controller';
import { EquipmentService } from './equipment.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [EquipmentCategoriesController, EquipmentTypesController],
  providers: [EquipmentService],
})
export class EquipmentModule {}
