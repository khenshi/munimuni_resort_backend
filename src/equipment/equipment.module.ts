import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { MediaModule } from '../media/media.module';
import { EquipmentTypeImagesController } from './equipment-type-images.controller';
import { EquipmentTypeImagesService } from './equipment-type-images.service';
import {
  EquipmentAssetsController,
  EquipmentCategoriesController,
  EquipmentTypesController,
} from './equipment.controller';
import { EquipmentService } from './equipment.service';

@Module({
  imports: [AuthModule, AuditModule, MediaModule],
  controllers: [
    EquipmentTypeImagesController,
    EquipmentCategoriesController,
    EquipmentTypesController,
    EquipmentAssetsController,
  ],
  providers: [EquipmentService, EquipmentTypeImagesService],
})
export class EquipmentModule {}
