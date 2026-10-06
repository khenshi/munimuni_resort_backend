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
  PackageImageListResponseDto,
  ReorderPackageImagesDto,
  UpdatePackageImageDto,
  UploadPackageImageDto,
} from './dto/package-images.dto';

const PACKAGE_IMAGE_LIMIT = 10;

const packageImageSelect = {
  id: true,
  packageId: true,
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
} satisfies Prisma.PackageImageSelect;

type PackageImageRecord = Prisma.PackageImageGetPayload<{
  select: typeof packageImageSelect;
}>;

@Injectable()
export class PackageImagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    @InjectPinoLogger(PackageImagesService.name)
    private readonly logger: PinoLogger,
    private readonly cache: CatalogCacheService,
  ) {}

  async upload(
    actor: AccessTokenPayload,
    packageId: string,
    file: Express.Multer.File | undefined,
    dto: UploadPackageImageDto,
    context: SessionContext,
  ): Promise<MediaImageResponseDto> {
    const owner = await this.prisma.package.findUnique({
      where: { id: packageId },
      select: { id: true, _count: { select: { images: true } } },
    });
    if (!owner) throw new NotFoundException('Package not found');
    if (owner._count.images >= PACKAGE_IMAGE_LIMIT) {
      throw new BadRequestException('Package image gallery cannot exceed 10');
    }

    const uploaded = await this.uploadToProvider(packageId, file);

    try {
      return await this.cache.afterCommit(['packages'], () =>
        this.prisma.$transaction(async (transaction) => {
          const images = await transaction.packageImage.findMany({
            where: { packageId },
            select: { id: true, position: true, isCover: true },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
          });
          if (images.length >= PACKAGE_IMAGE_LIMIT) {
            throw new ConflictException(
              'Package image gallery changed; retry the upload',
            );
          }

          const isCover = dto.isCover ?? images.length === 0;
          if (isCover) {
            await transaction.packageImage.updateMany({
              where: { packageId, isCover: true },
              data: { isCover: false },
            });
          }

          const image = await transaction.packageImage.create({
            data: {
              packageId,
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
            select: packageImageSelect,
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'package.image_uploaded',
              targetType: 'PACKAGE',
              targetId: packageId,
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
      await this.cleanupUpload(uploaded.publicId, packageId);
      this.throwIfImageConflict(error);
      throw error;
    }
  }

  async reorder(
    actor: AccessTokenPayload,
    packageId: string,
    dto: ReorderPackageImagesDto,
    context: SessionContext,
  ): Promise<PackageImageListResponseDto> {
    return this.cache.afterCommit(['packages'], () =>
      this.prisma.$transaction(async (transaction) => {
        const owner = await transaction.package.findUnique({
          where: { id: packageId },
          select: { id: true },
        });
        if (!owner) throw new NotFoundException('Package not found');

        const current = await transaction.packageImage.findMany({
          where: { packageId },
          select: packageImageSelect,
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        });
        this.assertCompleteOrder(current, dto.imageIds);

        if (current.length > 0) {
          await transaction.packageImage.updateMany({
            where: { packageId },
            data: { position: { increment: PACKAGE_IMAGE_LIMIT } },
          });
          for (const [position, imageId] of dto.imageIds.entries()) {
            await transaction.packageImage.update({
              where: { id: imageId },
              data: { position },
            });
          }
        }

        const images = await transaction.packageImage.findMany({
          where: { packageId },
          select: packageImageSelect,
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'package.images_reordered',
            targetType: 'PACKAGE',
            targetId: packageId,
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
    packageId: string,
    imageId: string,
    dto: UpdatePackageImageDto,
    context: SessionContext,
  ): Promise<MediaImageResponseDto> {
    try {
      return await this.cache.afterCommit(['packages'], () =>
        this.prisma.$transaction(async (transaction) => {
          const before = await transaction.packageImage.findFirst({
            where: { id: imageId, packageId },
            select: packageImageSelect,
          });
          if (!before) throw new NotFoundException('Package image not found');

          if (dto.isCover === true) {
            await transaction.packageImage.updateMany({
              where: { packageId, isCover: true, id: { not: imageId } },
              data: { isCover: false },
            });
          }

          const after = await transaction.packageImage.update({
            where: { id: imageId },
            data: {
              altText: dto.altText,
              isCover: dto.isCover,
            },
            select: packageImageSelect,
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'package.image_updated',
              targetType: 'PACKAGE',
              targetId: packageId,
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
    packageId: string,
    imageId: string,
    context: SessionContext,
  ): Promise<void> {
    const stored = await this.prisma.packageImage.findFirst({
      where: { id: imageId, packageId },
      select: packageImageSelect,
    });
    if (!stored) throw new NotFoundException('Package image not found');

    const providerResult = await this.deleteFromProvider(stored.publicId);

    try {
      await this.cache.afterCommit(['packages'], () =>
        this.prisma.$transaction(async (transaction) => {
          const current = await transaction.packageImage.findFirst({
            where: { id: imageId, packageId },
            select: packageImageSelect,
          });
          if (!current) throw new NotFoundException('Package image not found');

          await transaction.packageImage.delete({ where: { id: imageId } });
          const remaining = await transaction.packageImage.findMany({
            where: { packageId },
            select: packageImageSelect,
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
          });
          for (const [position, image] of remaining.entries()) {
            if (image.position !== position) {
              await transaction.packageImage.update({
                where: { id: image.id },
                data: { position },
              });
            }
          }
          if (current.isCover && remaining.length > 0) {
            await transaction.packageImage.update({
              where: { id: remaining[0].id },
              data: { isCover: true },
            });
          }

          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'package.image_deleted',
              targetType: 'PACKAGE',
              targetId: packageId,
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
          packageId,
          imageId,
          providerAssetMissing: !providerResult.deleted,
        },
        'Package image provider deletion succeeded but database cleanup failed',
      );
      this.throwIfImageConflict(error);
      throw error;
    }
  }

  private async uploadToProvider(
    packageId: string,
    file: Express.Multer.File | undefined,
  ) {
    try {
      return await this.media.uploadImage({
        file,
        target: { resourceType: 'packages', resourceId: packageId },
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
    packageId: string,
  ): Promise<void> {
    try {
      await this.media.deleteImage(publicId);
    } catch (error: unknown) {
      this.logger.error(
        { err: error, packageId, publicId },
        'Package image database save failed and provider cleanup also failed',
      );
    }
  }

  private assertCompleteOrder(
    current: PackageImageRecord[],
    imageIds: string[],
  ): void {
    const requested = new Set(imageIds);
    if (
      requested.size !== imageIds.length ||
      imageIds.length !== current.length ||
      current.some((image) => !requested.has(image.id))
    ) {
      throw new BadRequestException(
        'Image order must contain every package image exactly once',
      );
    }
  }

  private toResponse(image: PackageImageRecord): MediaImageResponseDto {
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
        'Package image gallery changed; retry the request',
      );
    }
  }
}
