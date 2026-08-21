import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import {
  EquipmentAssetsController,
  EquipmentCategoriesController,
  EquipmentTypesController,
} from './equipment.controller';
import { EquipmentService } from './equipment.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [
    EquipmentCategoriesController,
    EquipmentTypesController,
    EquipmentAssetsController,
  ],
  providers: [EquipmentService],
})
export class EquipmentModule {}
