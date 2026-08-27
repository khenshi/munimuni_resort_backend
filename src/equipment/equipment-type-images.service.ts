import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { MediaImageResponseDto } from '../media/media.dto';
import { MediaService } from '../media/media.service';
import { MediaProviderError } from '../media/media.types';
import { PrismaService } from '../prisma/prisma.service';
import {
  EquipmentTypeImageListResponseDto,
  ReorderEquipmentTypeImagesDto,
  UpdateEquipmentTypeImageDto,
  UploadEquipmentTypeImageDto,
} from './dto/equipment-type-images.dto';

const EQUIPMENT_TYPE_IMAGE_LIMIT = 5;

const equipmentTypeImageSelect = {
  id: true,
  equipmentTypeId: true,
  providerAssetId: true,
  publicId: true,
  secureUrl: true,
  format: true,
  mimeType: true,
  width: true,
  height: true,
  sizeBytes: true,
  altText: true,
  position: true,
  isCover: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.EquipmentTypeImageSelect;

type EquipmentTypeImageRecord = Prisma.EquipmentTypeImageGetPayload<{
  select: typeof equipmentTypeImageSelect;
}>;

@Injectable()
export class EquipmentTypeImagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    @InjectPinoLogger(EquipmentTypeImagesService.name)
    private readonly logger: PinoLogger,
  ) {}

  async upload(
    actor: AccessTokenPayload,
    equipmentTypeId: string,
    file: Express.Multer.File | undefined,
    dto: UploadEquipmentTypeImageDto,
    context: SessionContext,
  ): Promise<MediaImageResponseDto> {
    const owner = await this.prisma.equipmentType.findUnique({
      where: { id: equipmentTypeId },
      select: { id: true, _count: { select: { images: true } } },
    });
    if (!owner) throw new NotFoundException('Equipment type not found');
    if (owner._count.images >= EQUIPMENT_TYPE_IMAGE_LIMIT) {
      throw new BadRequestException(
        'Equipment type image gallery cannot exceed 5',
      );
    }

    const uploaded = await this.uploadToProvider(equipmentTypeId, file);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const images = await transaction.equipmentTypeImage.findMany({
          where: { equipmentTypeId },
          select: { id: true, position: true, isCover: true },
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        });
        if (images.length >= EQUIPMENT_TYPE_IMAGE_LIMIT) {
          throw new ConflictException(
            'Equipment type image gallery changed; retry the upload',
          );
        }

        const isCover = dto.isCover ?? images.length === 0;
        if (isCover) {
          await transaction.equipmentTypeImage.updateMany({
            where: { equipmentTypeId, isCover: true },
            data: { isCover: false },
          });
        }

        const image = await transaction.equipmentTypeImage.create({
          data: {
            equipmentTypeId,
            providerAssetId: uploaded.providerAssetId,
            publicId: uploaded.publicId,
            secureUrl: uploaded.secureUrl,
            format: uploaded.format,
            mimeType: uploaded.mimeType,
            width: uploaded.width,
            height: uploaded.height,
            sizeBytes: uploaded.sizeBytes,
            altText: dto.altText ?? null,
            position: images.length,
            isCover,
          },
          select: equipmentTypeImageSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'equipment_type.image_uploaded',
            targetType: 'EQUIPMENT_TYPE',
            targetId: equipmentTypeId,
            details: {
              imageId: image.id,
              position: image.position,
              isCover: image.isCover,
              altText: image.altText,
            },
            context,
          },
          transaction,
        );

        return this.toResponse(image);
      });
    } catch (error: unknown) {
      await this.cleanupUpload(uploaded.publicId, equipmentTypeId);
      this.throwIfImageConflict(error);
      throw error;
    }
  }

  async reorder(
    actor: AccessTokenPayload,
    equipmentTypeId: string,
    dto: ReorderEquipmentTypeImagesDto,
    context: SessionContext,
  ): Promise<EquipmentTypeImageListResponseDto> {
    return this.prisma.$transaction(async (transaction) => {
      const owner = await transaction.equipmentType.findUnique({
        where: { id: equipmentTypeId },
        select: { id: true },
      });
      if (!owner) throw new NotFoundException('Equipment type not found');

      const current = await transaction.equipmentTypeImage.findMany({
        where: { equipmentTypeId },
        select: equipmentTypeImageSelect,
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
      this.assertCompleteOrder(current, dto.imageIds);

      if (current.length > 0) {
        await transaction.equipmentTypeImage.updateMany({
          where: { equipmentTypeId },
          data: { position: { increment: EQUIPMENT_TYPE_IMAGE_LIMIT } },
        });
        for (const [position, imageId] of dto.imageIds.entries()) {
          await transaction.equipmentTypeImage.update({
            where: { id: imageId },
            data: { position },
          });
        }
      }

      const images = await transaction.equipmentTypeImage.findMany({
        where: { equipmentTypeId },
        select: equipmentTypeImageSelect,
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'equipment_type.images_reordered',
          targetType: 'EQUIPMENT_TYPE',
          targetId: equipmentTypeId,
          details: { imageIds: dto.imageIds },
          context,
        },
        transaction,
      );

      return { images: images.map((image) => this.toResponse(image)) };
    });
  }

  async update(
    actor: AccessTokenPayload,
    equipmentTypeId: string,
    imageId: string,
    dto: UpdateEquipmentTypeImageDto,
    context: SessionContext,
  ): Promise<MediaImageResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const before = await transaction.equipmentTypeImage.findFirst({
          where: { id: imageId, equipmentTypeId },
          select: equipmentTypeImageSelect,
        });
        if (!before) {
          throw new NotFoundException('Equipment type image not found');
        }

        if (dto.isCover === true) {
          await transaction.equipmentTypeImage.updateMany({
            where: {
              equipmentTypeId,
              isCover: true,
              id: { not: imageId },
            },
            data: { isCover: false },
          });
        }

        const after = await transaction.equipmentTypeImage.update({
          where: { id: imageId },
          data: {
            altText: dto.altText,
            isCover: dto.isCover,
          },
          select: equipmentTypeImageSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'equipment_type.image_updated',
            targetType: 'EQUIPMENT_TYPE',
            targetId: equipmentTypeId,
            details: {
              imageId,
              before: { altText: before.altText, isCover: before.isCover },
              after: { altText: after.altText, isCover: after.isCover },
            },
            context,
          },
          transaction,
        );

        return this.toResponse(after);
      });
    } catch (error: unknown) {
      this.throwIfImageConflict(error);
      throw error;
    }
  }

  async delete(
    actor: AccessTokenPayload,
    equipmentTypeId: string,
    imageId: string,
    context: SessionContext,
  ): Promise<void> {
    const stored = await this.prisma.equipmentTypeImage.findFirst({
      where: { id: imageId, equipmentTypeId },
      select: equipmentTypeImageSelect,
    });
    if (!stored) {
      throw new NotFoundException('Equipment type image not found');
    }

    const providerResult = await this.deleteFromProvider(stored.publicId);

    try {
      await this.prisma.$transaction(async (transaction) => {
        const current = await transaction.equipmentTypeImage.findFirst({
          where: { id: imageId, equipmentTypeId },
          select: equipmentTypeImageSelect,
        });
        if (!current) {
          throw new NotFoundException('Equipment type image not found');
        }

        await transaction.equipmentTypeImage.delete({
          where: { id: imageId },
        });
        const remaining = await transaction.equipmentTypeImage.findMany({
          where: { equipmentTypeId },
          select: equipmentTypeImageSelect,
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        });
        for (const [position, image] of remaining.entries()) {
          if (image.position !== position) {
            await transaction.equipmentTypeImage.update({
              where: { id: image.id },
              data: { position },
            });
          }
        }
        if (current.isCover && remaining.length > 0) {
          await transaction.equipmentTypeImage.update({
            where: { id: remaining[0].id },
            data: { isCover: true },
          });
        }

        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'equipment_type.image_deleted',
            targetType: 'EQUIPMENT_TYPE',
            targetId: equipmentTypeId,
            details: {
              imageId,
              position: current.position,
              wasCover: current.isCover,
            },
            context,
          },
          transaction,
        );
      });
    } catch (error: unknown) {
      this.logger.error(
        {
          err: error,
          equipmentTypeId,
          imageId,
          providerAssetMissing: !providerResult.deleted,
        },
        'Equipment type image provider deletion succeeded but database cleanup failed',
      );
      this.throwIfImageConflict(error);
      throw error;
    }
  }

  private async uploadToProvider(
    equipmentTypeId: string,
    file: Express.Multer.File | undefined,
  ) {
    try {
      return await this.media.uploadImage({
        file,
        target: {
          resourceType: 'equipment-types',
          resourceId: equipmentTypeId,
        },
      });
    } catch (error: unknown) {
      if (error instanceof MediaProviderError) {
        throw new BadGatewayException('Media storage upload failed');
      }
      throw error;
    }
  }

  private async deleteFromProvider(publicId: string) {
    try {
      return await this.media.deleteImage(publicId);
    } catch (error: unknown) {
      if (error instanceof MediaProviderError) {
        throw new BadGatewayException('Media storage deletion failed');
      }
      throw error;
    }
  }

  private async cleanupUpload(
    publicId: string,
    equipmentTypeId: string,
  ): Promise<void> {
    try {
      await this.media.deleteImage(publicId);
    } catch (error: unknown) {
      this.logger.error(
        { err: error, equipmentTypeId, publicId },
        'Equipment type image database save failed and provider cleanup also failed',
      );
    }
  }

  private assertCompleteOrder(
    current: EquipmentTypeImageRecord[],
    imageIds: string[],
  ): void {
    const requested = new Set(imageIds);
    if (
      requested.size !== imageIds.length ||
      imageIds.length !== current.length ||
      current.some((image) => !requested.has(image.id))
    ) {
      throw new BadRequestException(
        'Image order must contain every equipment type image exactly once',
      );
    }
  }

  private toResponse(image: EquipmentTypeImageRecord): MediaImageResponseDto {
    return {
      id: image.id,
      url: image.secureUrl,
      width: image.width,
      height: image.height,
      format: image.format,
      altText: image.altText,
      position: image.position,
      isCover: image.isCover,
    };
  }

  private throwIfImageConflict(error: unknown): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'Equipment type image gallery changed; retry the request',
      );
    }
  }
}
