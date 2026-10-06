import { CatalogCacheService } from '../common/cache/catalog-cache.service';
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
  AccommodationTypeImageListResponseDto,
  ReorderAccommodationTypeImagesDto,
  UpdateAccommodationTypeImageDto,
  UploadAccommodationTypeImageDto,
} from './dto/accommodation-type-images.dto';

const ACCOMMODATION_TYPE_IMAGE_LIMIT = 10;

const accommodationTypeImageSelect = {
  id: true,
  accommodationTypeId: true,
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
} satisfies Prisma.AccommodationTypeImageSelect;

type AccommodationTypeImageRecord = Prisma.AccommodationTypeImageGetPayload<{
  select: typeof accommodationTypeImageSelect;
}>;

@Injectable()
export class AccommodationTypeImagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    @InjectPinoLogger(AccommodationTypeImagesService.name)
    private readonly logger: PinoLogger,
    private readonly cache: CatalogCacheService,
  ) {}

  async upload(
    actor: AccessTokenPayload,
    accommodationTypeId: string,
    file: Express.Multer.File | undefined,
    dto: UploadAccommodationTypeImageDto,
    context: SessionContext,
  ): Promise<MediaImageResponseDto> {
    const owner = await this.prisma.accommodationType.findUnique({
      where: { id: accommodationTypeId },
      select: { id: true, _count: { select: { images: true } } },
    });
    if (!owner) throw new NotFoundException('Accommodation type not found');
    if (owner._count.images >= ACCOMMODATION_TYPE_IMAGE_LIMIT) {
      throw new BadRequestException(
        'Accommodation type image gallery cannot exceed 10',
      );
    }

    const uploaded = await this.uploadToProvider(accommodationTypeId, file);

    try {
      return await this.cache.afterCommit(['accommodations', 'packages'], () =>
        this.prisma.$transaction(async (transaction) => {
          const images = await transaction.accommodationTypeImage.findMany({
            where: { accommodationTypeId },
            select: { id: true, position: true, isCover: true },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
          });
          if (images.length >= ACCOMMODATION_TYPE_IMAGE_LIMIT) {
            throw new ConflictException(
              'Accommodation type image gallery changed; retry the upload',
            );
          }

          const isCover = dto.isCover ?? images.length === 0;
          if (isCover) {
            await transaction.accommodationTypeImage.updateMany({
              where: { accommodationTypeId, isCover: true },
              data: { isCover: false },
            });
          }

          const image = await transaction.accommodationTypeImage.create({
            data: {
              accommodationTypeId,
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
            select: accommodationTypeImageSelect,
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'accommodation_type.image_uploaded',
              targetType: 'ACCOMMODATION_TYPE',
              targetId: accommodationTypeId,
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
        }),
      );
    } catch (error: unknown) {
      await this.cleanupUpload(uploaded.publicId, accommodationTypeId);
      this.throwIfImageConflict(error);
      throw error;
    }
  }

  async reorder(
    actor: AccessTokenPayload,
    accommodationTypeId: string,
    dto: ReorderAccommodationTypeImagesDto,
    context: SessionContext,
  ): Promise<AccommodationTypeImageListResponseDto> {
    return this.cache.afterCommit(['accommodations', 'packages'], () =>
      this.prisma.$transaction(async (transaction) => {
        const owner = await transaction.accommodationType.findUnique({
          where: { id: accommodationTypeId },
          select: { id: true },
        });
        if (!owner) throw new NotFoundException('Accommodation type not found');

        const current = await transaction.accommodationTypeImage.findMany({
          where: { accommodationTypeId },
          select: accommodationTypeImageSelect,
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        });
        this.assertCompleteOrder(current, dto.imageIds);

        if (current.length > 0) {
          await transaction.accommodationTypeImage.updateMany({
            where: { accommodationTypeId },
            data: { position: { increment: ACCOMMODATION_TYPE_IMAGE_LIMIT } },
          });
          for (const [position, imageId] of dto.imageIds.entries()) {
            await transaction.accommodationTypeImage.update({
              where: { id: imageId },
              data: { position },
            });
          }
        }

        const images = await transaction.accommodationTypeImage.findMany({
          where: { accommodationTypeId },
          select: accommodationTypeImageSelect,
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'accommodation_type.images_reordered',
            targetType: 'ACCOMMODATION_TYPE',
            targetId: accommodationTypeId,
            details: { imageIds: dto.imageIds },
            context,
          },
          transaction,
        );

        return { images: images.map((image) => this.toResponse(image)) };
      }),
    );
  }

  async update(
    actor: AccessTokenPayload,
    accommodationTypeId: string,
    imageId: string,
    dto: UpdateAccommodationTypeImageDto,
    context: SessionContext,
  ): Promise<MediaImageResponseDto> {
    try {
      return await this.cache.afterCommit(['accommodations', 'packages'], () =>
        this.prisma.$transaction(async (transaction) => {
          const before = await transaction.accommodationTypeImage.findFirst({
            where: { id: imageId, accommodationTypeId },
            select: accommodationTypeImageSelect,
          });
          if (!before) {
            throw new NotFoundException('Accommodation type image not found');
          }

          if (dto.isCover === true) {
            await transaction.accommodationTypeImage.updateMany({
              where: {
                accommodationTypeId,
                isCover: true,
                id: { not: imageId },
              },
              data: { isCover: false },
            });
          }

          const after = await transaction.accommodationTypeImage.update({
            where: { id: imageId },
            data: {
              altText: dto.altText,
              isCover: dto.isCover,
            },
            select: accommodationTypeImageSelect,
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'accommodation_type.image_updated',
              targetType: 'ACCOMMODATION_TYPE',
              targetId: accommodationTypeId,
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
        }),
      );
    } catch (error: unknown) {
      this.throwIfImageConflict(error);
      throw error;
    }
  }

  async delete(
    actor: AccessTokenPayload,
    accommodationTypeId: string,
    imageId: string,
    context: SessionContext,
  ): Promise<void> {
    const stored = await this.prisma.accommodationTypeImage.findFirst({
      where: { id: imageId, accommodationTypeId },
      select: accommodationTypeImageSelect,
    });
    if (!stored) {
      throw new NotFoundException('Accommodation type image not found');
    }

    const providerResult = await this.deleteFromProvider(stored.publicId);

    try {
      await this.cache.afterCommit(['accommodations', 'packages'], () =>
        this.prisma.$transaction(async (transaction) => {
          const current = await transaction.accommodationTypeImage.findFirst({
            where: { id: imageId, accommodationTypeId },
            select: accommodationTypeImageSelect,
          });
          if (!current) {
            throw new NotFoundException('Accommodation type image not found');
          }

          await transaction.accommodationTypeImage.delete({
            where: { id: imageId },
          });
          const remaining = await transaction.accommodationTypeImage.findMany({
            where: { accommodationTypeId },
            select: accommodationTypeImageSelect,
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
          });
          for (const [position, image] of remaining.entries()) {
            if (image.position !== position) {
              await transaction.accommodationTypeImage.update({
                where: { id: image.id },
                data: { position },
              });
            }
          }
          if (current.isCover && remaining.length > 0) {
            await transaction.accommodationTypeImage.update({
              where: { id: remaining[0].id },
              data: { isCover: true },
            });
          }

          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'accommodation_type.image_deleted',
              targetType: 'ACCOMMODATION_TYPE',
              targetId: accommodationTypeId,
              details: {
                imageId,
                position: current.position,
                wasCover: current.isCover,
              },
              context,
            },
            transaction,
          );
        }),
      );
    } catch (error: unknown) {
      this.logger.error(
        {
          err: error,
          accommodationTypeId,
          imageId,
          providerAssetMissing: !providerResult.deleted,
        },
        'Accommodation type image provider deletion succeeded but database cleanup failed',
      );
      this.throwIfImageConflict(error);
      throw error;
    }
  }

  private async uploadToProvider(
    accommodationTypeId: string,
    file: Express.Multer.File | undefined,
  ) {
    try {
      return await this.media.uploadImage({
        file,
        target: {
          resourceType: 'accommodation-types',
          resourceId: accommodationTypeId,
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
    accommodationTypeId: string,
  ): Promise<void> {
    try {
      await this.media.deleteImage(publicId);
    } catch (error: unknown) {
      this.logger.error(
        { err: error, accommodationTypeId, publicId },
        'Accommodation type image database save failed and provider cleanup also failed',
      );
    }
  }

  private assertCompleteOrder(
    current: AccommodationTypeImageRecord[],
    imageIds: string[],
  ): void {
    const requested = new Set(imageIds);
    if (
      requested.size !== imageIds.length ||
      imageIds.length !== current.length ||
      current.some((image) => !requested.has(image.id))
    ) {
      throw new BadRequestException(
        'Image order must contain every accommodation type image exactly once',
      );
    }
  }

  private toResponse(
    image: AccommodationTypeImageRecord,
  ): MediaImageResponseDto {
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
        'Accommodation type image gallery changed; retry the request',
      );
    }
  }
}
